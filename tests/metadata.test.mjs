import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSource } from "../shared/archive.ts";
import { linkMetadata, lookupMetadata } from "../server/metadata.ts";

test("Attribution comes from the original permalink before tracking and handles are stripped", () => {
  const tweet = parseSource(
    "https://x.com/dril/status/384408932061417472?s=20",
  );
  assert.deepEqual(linkMetadata(tweet), {
    creator: "@dril",
    published: "2013-09-29T20:06:46.033Z",
  });
  assert.equal(linkMetadata(parseSource(tweet.url)).creator, undefined);
  const ig = parseSource(
    "https://www.instagram.com/world_record_egg/p/BsOGulcndj-/",
  );
  assert.deepEqual(linkMetadata(ig), {
    creator: "@world_record_egg",
    published: "2019-01-04",
  });
  assert.equal(ig.timestamp, undefined);
  assert.equal(
    linkMetadata(parseSource("https://instagram.com/p/abcd")).published,
    undefined,
  );
});

test("Stack Exchange metadata targets the exact comment and normalizes UTC", async (t) => {
  const source = parseSource(
    "https://stackoverflow.com/questions/2314/example#comment123_2314",
  );
  const lookup = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      items: [
        {
          owner: { display_name: "A &amp; B" },
          creation_date: 1258153470,
          body: "<p>Some &amp; text</p>",
        },
      ],
    }),
  );
  assert.deepEqual(await lookupMetadata(source), {
    creator: "A & B",
    published: "2009-11-13T23:04:30.000Z",
    title: "Some & text",
    accessible: true,
    embed: true,
  });
  assert.equal(
    lookup.mock.calls[0].arguments[0],
    "https://api.stackexchange.com/2.3/comments/123?site=stackoverflow.com&filter=withbody",
  );
  assert.equal(lookup.mock.calls[0].arguments[1].redirect, "manual");
});
test("Missing metadata and comment links do not attribute the parent video", async (t) => {
  const failed = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("", { status: 403 }),
  );
  assert.deepEqual(
    await lookupMetadata(
      parseSource("https://youtu.be/jNQXAC9IVRw?lc=testcomment"),
    ),
    {
      issue:
        "The video page does not identify this commenter or the comment date.",
    },
  );
  assert.equal(failed.mock.callCount(), 0);
  assert.deepEqual(
    await lookupMetadata(parseSource("https://stackoverflow.com/a/1732454")),
    { issue: "The provider restricted access." },
  );
  assert.equal(failed.mock.callCount(), 1);
});
