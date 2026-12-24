import { test } from "node:test";
import assert from "node:assert/strict";
import { routeFor } from "../src/navigation.ts";

function route(path, state) {
  return routeFor(new URL(path, "https://museum.example"), state);
}

test("Legacy feed links retain their platform, sort and archive jump", () => {
  for (const path of [
    "/boards/youtube?sort=old",
    "/?platform=youtube&sort=old&utm_source=share#archive",
  ]) {
    const current = route(path);
    assert.equal(current.path, "/youtube");
    assert.equal(current.page, "");
    assert.equal(current.activePlatform.name, "YouTube");
    assert.equal(current.sort, "old");
    assert.equal(current.jump, true);
  }
  assert.equal(route("/?platform=retired").path, "/");
  assert.equal(route("/stack-exchange/").activePlatform.name, "Stack Exchange");
});

test("Clean paths preserve shared destinations without carrying tracking parameters", () => {
  for (const [old, clean] of [
    ["/?utm_source=x", "/"],
    ["/find/candles?ref=share#archive", "/find/candles"],
    ["/collector/museum/", "/collector/museum"],
    ["/hall-of-fame?via=twitter", "/hall-of-fame"],
    ["/profile?view=seconded", "/profile/seconded"],
    ["/review?view=pending", "/review"],
    ["/review?view=eligible", "/review/eligible"],
  ]) {
    const current = route(old);
    assert.equal(current.path, clean);
    assert.equal(route(clean).view, current.view);
  }
});

test("Search terms and sorts belong to their own browser history entries", () => {
  const q = "https://example.com/post?x=3&y=4#comment";
  const old = route("/search?q=" + encodeURIComponent(q));
  assert.equal(old.path, "/search");
  assert.equal(old.q, q);
  assert.equal(route("/search", { q }).q, q);
  assert.equal(route("/search").q, "");
  const sorted = route("/instagram", { q, sort: "top" });
  assert.equal(sorted.path, "/instagram");
  assert.equal(sorted.sort, "top");
  assert.equal(sorted.q, "");
});
