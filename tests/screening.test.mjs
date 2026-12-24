import { collection, databaseBinding } from "./database.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { assess, screen } from "../server/screening.ts";
import { lookupMetadata } from "../server/metadata.ts";
import { parseSource, cutoff } from "../shared/archive.ts";
const post = parseSource("https://stackoverflow.com/a/1732454");
const complete = {
  creator: "bobince",
  published: "2009-11-13T23:04:30.000Z",
  accessible: true,
  embed: true,
  title: "Original text",
};
test("Public eligible posts get evidence but still require a curator", () => {
  const ready = assess(post, complete);
  assert.equal(ready.screening, "ready");
  assert.match(ready.evidence, /1732454/);
  for (const missing of ["creator", "published", "accessible", "embed"]) {
    const flagged = assess(post, { ...complete, [missing]: undefined });
    assert.equal(flagged.screening, "verify");
    assert.equal(flagged.evidence, null);
  }
});
test("Reject confirmed late dates but never reject on an estimated date", () => {
  for (const date of [cutoff, "2022-12-01", "2022-11-30T19:38:39.000Z"]) {
    const result = assess(post, { ...complete, published: date });
    assert.equal(result.screening, "ineligible");
    assert(result.reason);
  }
  assert.equal(
    assess(post, { ...complete, published: "2022-11-30" }).screening,
    "verify",
  );
  assert.equal(
    assess(post, { ...complete, published: "2022-11-30T19:38:38.000Z" })
      .screening,
    "verify",
  );
  assert.equal(
    assess(parseSource("https://x.com/sama/status/1598038815599661056"), {})
      .screening,
    "ineligible",
  );
  assert.equal(
    assess(post, { ...complete, published: "2022-11-30T19:38:37.999Z" })
      .screening,
    "ready",
  );
});
test("Background checks store the result only against the pending attempt", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      items: [
        {
          creation_date: Date.parse(cutoff) / 1000 + 5,
          owner: { display_name: "Name" },
          title: "Late answer",
          body: "<p>Late</p>",
        },
      ],
    }),
  );
  const calls = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({ run: () => calls.push({ sql, args }) }),
    }),
  };
  await screen(db, "sample", post.url, 123);
  assert.equal(calls.length, 1);
  assert.match(
    calls[0].sql,
    /WHERE id=\? AND status='pending' AND screening='checking' AND check_started=\?/,
  );
  assert(calls[0].args.includes("rejected"));
  assert.deepEqual(calls[0].args.slice(-2), ["sample", 123]);
});
test("Match the returned tweet ID, replace a forged handle and store plain words", async (t) => {
  const source = parseSource("https://x.com/other/status/384408932061417472");
  const data = {
    url: "https://x.com/dril/status/384408932061417472",
    author_url: "https://x.com/dril",
    html: '<blockquote><p>one<br>two &amp; <a href="#">three</a></p></blockquote><script>bad()</script>',
  };
  t.mock.method(globalThis, "fetch", async () => Response.json(data));
  const check = assess(source, await lookupMetadata(source));
  assert.equal(check.creator, "@dril");
  assert.equal(check.title, "one\ntwo & three");
  assert.equal(check.screening, "ready");
  data.url = "https://x.com/dril/status/384408932061417473";
  assert.equal(
    assess(source, await lookupMetadata(source)).screening,
    "verify",
  );
});

test("Late screening cannot replace a curator decision or a newer attempt", async (t) => {
  const db = collection();
  t.after(() => db.close());
  const binding = databaseBinding(db);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      items: [
        {
          creation_date: 1483228800,
          owner: { display_name: "Example" },
          body: "Answer",
        },
      ],
    }),
  );
  for (const [status, started] of [
    ["rejected", 1],
    ["pending", 2],
  ]) {
    db.prepare(
      "UPDATE finds SET status=?, screening='checking', check_started=?, check_note='preserve' WHERE id='regex'",
    ).run(status, started);
    const before = db.prepare("SELECT * FROM finds WHERE id='regex'").get();
    await screen(binding, "regex", post.url, 1);
    await screen(binding, "regex", "invalid", 1);
    assert.deepEqual(
      db.prepare("SELECT * FROM finds WHERE id='regex'").get(),
      before,
    );
  }
  await screen(binding, "regex", post.url, 2);
  assert.equal(
    db.prepare("SELECT screening FROM finds WHERE id='regex'").get().screening,
    "ready",
  );
});
