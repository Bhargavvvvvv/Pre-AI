import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BodyTooLarge,
  readBounded,
  readJson,
  metadataJsonLimit,
  metadataHtmlLimit,
  formLimit,
} from "../shared/body.ts";
import { lookupMetadata } from "../server/metadata.ts";
import { assess } from "../server/screening.ts";
import { parseSource } from "../shared/archive.ts";

function streamed(chunks, length) {
  const events = { reads: 0, cancelled: false };
  const stream = new ReadableStream(
    {
      pull(controller) {
        const chunk = chunks[events.reads++];
        if (chunk) controller.enqueue(chunk);
        else controller.close();
      },
      cancel() {
        events.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return {
    events,
    response: new Response(stream, {
      headers: length === undefined ? {} : { "Content-Length": String(length) },
    }),
  };
}

test("Form, provider JSON and HTML budgets count actual bytes, including split UTF-8", async () => {
  for (const limit of [formLimit, metadataJsonLimit, metadataHtmlLimit]) {
    const bytes = new TextEncoder().encode('"é"' + " ".repeat(limit - 4));
    for (const size of [limit - 1, limit]) {
      const { response, events } = streamed([
        bytes.subarray(0, 2),
        bytes.subarray(2, size),
      ]);
      assert.equal(
        await readBounded(response, limit, (r) => r.text()).then((s) =>
          s.trim(),
        ),
        '"é"',
      );
      assert.equal(events.cancelled, false);
    }
    for (const length of [undefined, 1]) {
      const { response, events } = streamed(
        [bytes, Uint8Array.of(32), bytes],
        length,
      );
      await assert.rejects(readJson(response, limit), BodyTooLarge);
      assert.equal(events.cancelled, true);
      assert.equal(events.reads, 2);
    }
    const { response, events } = streamed([bytes], limit + 1);
    await assert.rejects(readJson(response, limit), BodyTooLarge);
    assert.deepEqual(events, { reads: 0, cancelled: true });
  }
});

test("An oversized provider reply leaves a nomination for manual verification", async (t) => {
  const source = parseSource("https://stackoverflow.com/a/1732454");
  const { response, events } = streamed([
    new Uint8Array(metadataJsonLimit + 1),
  ]);
  t.mock.method(globalThis, "fetch", async () => response);
  const check = assess(source, await lookupMetadata(source));
  assert.equal(check.screening, "verify");
  assert.match(check.note, /too large/);
  assert.equal(check.evidence, null);
  assert.equal(events.cancelled, true);
});

test("A large YouTube page cannot be certified from just its oEmbed result", async (t) => {
  const source = parseSource("https://youtu.be/jNQXAC9IVRw");
  const { response, events } = streamed([
    new Uint8Array(metadataHtmlLimit + 1),
  ]);
  t.mock.method(globalThis, "fetch", async (url) =>
    url === source.url
      ? response
      : Response.json({
          author_name: "Test",
          title: "Test",
          html: "<iframe></iframe>",
        }),
  );
  // Model the native parser wrapping a stream failure in a generic error.
  class Parser {
    on() {
      return this;
    }
    transform(input) {
      return {
        body: {
          pipeTo: async () => {
            await input.text().catch(() => {
              throw Error("Parser failed");
            });
          },
        },
      };
    }
  }
  const old = globalThis.HTMLRewriter;
  globalThis.HTMLRewriter = Parser;
  t.after(() => {
    if (old === undefined) delete globalThis.HTMLRewriter;
    else globalThis.HTMLRewriter = old;
  });
  const data = await lookupMetadata(source);
  assert.match(data.issue, /too large/);
  assert.equal(data.accessible, undefined);
  assert.equal(events.cancelled, true);
});
