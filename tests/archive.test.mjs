import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSource,
  presentationFor,
  announcement,
  cutoff,
  checkDate,
  boards,
} from "../shared/archive.ts";
import { readFileSync } from "node:fs";

test("Announcement is the first ineligible millisecond", () => {
  assert.equal(parseSource(announcement).timestamp, cutoff);
  for (const value of [
    cutoff,
    "2022-11-30",
    "2022-12-01",
    "2021-02-29",
    "invalid",
    "2022-11-30T00:00:00",
  ])
    assert.throws(() => checkDate(value));
  for (const value of ["2022-11-30T19:38:38.420Z", "2022-11-29"])
    assert.equal(checkDate(value), value);
});
test("Opening collection covers all platforms, has eligible dates and round-trips", () => {
  const finds = JSON.parse(readFileSync("public/opening.json"));
  assert.equal(new Set(finds.map((f) => f.platform)).size, boards.length);
  for (const f of finds) {
    checkDate(f.published);
    const source = parseSource(f.url);
    assert.equal(f.platform, source.platform);
    assert.equal(parseSource(source.url).key, source.key);
    if (source.timestamp && f.platform === "TikTok") {
      // The upload ID can precede TikTok's published createTime by seconds.
      const lag = Date.parse(f.published) - Date.parse(source.timestamp);
      assert(lag >= 0 && lag < 60000);
    } else if (source.timestamp) assert.equal(source.timestamp, f.published);
  }
});
test("Duplicate links share a key, comments and parents stay separate", () => {
  const key = (s) => parseSource("https://" + s).key;
  for (const [a, b] of [
    [
      "twitter.com/dril/status/384408932061417472?s=20",
      "x.com/i/status/384408932061417472",
    ],
    ["youtu.be/jNQXAC9IVRw?t=2", "www.youtube.com/watch?v=jNQXAC9IVRw"],
    ["instagram.com/reel/abcd/", "instagram.com/p/abcd"],
    [
      "www.reddit.com/r/posts/comments/abc/slug/foo/?context=3",
      "old.reddit.com/comments/abc/_/foo/",
    ],
    [
      "stackoverflow.com/questions/1732348/foo/1732454#1732454",
      "stackoverflow.com/a/1732454/12",
    ],
  ])
    assert.equal(key(a), key(b));
  assert.notEqual(key("redd.it/abc"), key("reddit.com/comments/abc/_/foo"));
  assert.notEqual(
    key("youtu.be/jNQXAC9IVRw?lc=abcde"),
    key("youtu.be/jNQXAC9IVRw"),
  );
});
test("Reject arbitrary URLs and profile links", () => {
  for (const bad of [
    "https://x.com.evil.example/user/status/123",
    "javascript:alert(1)",
    "https://youtube.com/@hello",
    "https://x.com@localhost/a/status/123",
    "http://127.0.0.1/",
    "https://x.com/u/status/1%2F2",
    "https://reddit.com/r/test",
  ])
    assert.throws(() => parseSource(bad));
});
test("TikTok time rounded to the launch second stays unresolved", () => {
  const encoded = BigInt(Math.floor(Date.parse(cutoff) / 1000)) << 32n;
  assert.equal(
    parseSource("https://www.tiktok.com/@example/video/" + encoded).timestamp,
    undefined,
  );
});

test("Embeds are derived from supported links, without a curator opt-in", () => {
  for (const [url, host] of [
    ["https://youtu.be/Ll-lia-FEIY", "www.youtube-nocookie.com"],
    [
      "https://twitter.com/dril/status/384408932061417472",
      "platform.twitter.com",
    ],
    ["https://www.instagram.com/p/BsOGulcndj-/", "www.instagram.com"],
    [
      "https://www.reddit.com/r/example/comments/abc/_/xyz/",
      "embed.reddit.com",
    ],
    [
      "https://www.tiktok.com/@example/video/6891234567890123456",
      "www.tiktok.com",
    ],
  ]) {
    const preview = presentationFor({ url, preview: 0 });
    assert.equal(preview.kind, "frame");
    assert.equal(new URL(preview.url).hostname, host);
    assert.notEqual(presentationFor({ url, protected_music: 1 }).kind, "frame");
  }
  assert.equal(presentationFor({ url: "invalid" }).kind, "excerpt");
  assert.equal(
    presentationFor({ url: "https://youtu.be/jNQXAC9IVRw?lc=abcde" }).kind,
    "comment",
  );
  const opening = JSON.parse(readFileSync("public/opening.json"));
  const views = opening.map(presentationFor);
  assert.equal(views.filter((v) => v.kind === "frame").length, 83);
  assert.equal(views.filter((v) => v.kind === "stills").length, 1);
  assert.equal(views.filter((v) => v.kind === "stack").length, 20);
});
test("Build Stack Exchange embeds for answers, questions and comments", () => {
  for (const [url, resource] of [
    ["https://stackoverflow.com/a/1732454", "answers/1732454"],
    ["https://math.stackexchange.com/questions/2314/example", "questions/2314"],
    [
      "https://superuser.com/questions/2314/example#comment123_2314",
      "comments/123",
    ],
  ]) {
    const preview = presentationFor({ url });
    assert.equal(preview.kind, "stack");
    const api = new URL(preview.url);
    assert.equal(api.origin, "https://api.stackexchange.com");
    assert.equal(api.pathname, "/2.3/" + resource);
    assert.equal(api.searchParams.get("site"), new URL(url).hostname);
  }
});
