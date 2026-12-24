import { resolve } from "node:path";
import {
  credential,
  googleButton,
  testProject,
  ownerClaims,
} from "./google.mjs";
import { chromium } from "playwright";
import { unstable_readConfig } from "wrangler";
import { spawn, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const folder = mkdtempSync(tmpdir() + "/muhb-"),
  cli = "node_modules/.bin/wrangler";
const origin = "http://127.0.0.1:8796";
// Pages runs from a disposable directory with a linked dist. Explicitly
// select the same local D1 store as the migration commands below.
const database = unstable_readConfig({}).d1_databases.find(
  (binding) => binding.binding === "DB",
);
assert(database?.database_id, "Expected the DB binding in wrangler.jsonc");
const key = await testProject(folder);
execFileSync(
  cli,
  [
    "d1",
    "migrations",
    "apply",
    "muhb-archive",
    "--local",
    "--persist-to",
    folder,
  ],
  { stdio: "ignore" },
);
// Keep the interactive fixture small so each provider failure is deterministic.
// The full 95-post collection is exercised in collection.test.mjs.
execFileSync(
  cli,
  [
    "d1",
    "execute",
    "muhb-archive",
    "--local",
    "--persist-to",
    folder,
    "--command",
    "UPDATE finds SET status='removed' WHERE id LIKE 'collection-%' AND collector='museum'",
  ],
  { stdio: "ignore" },
);
const server = spawn(
  resolve(cli),
  [
    "pages",
    "dev",
    "dist",
    "--d1",
    "DB=" + database.database_id,
    "--persist-to",
    folder,
    "--port",
    "8796",
    "--inspector-port",
    "9521",
  ],
  { cwd: folder, stdio: "ignore", detached: true },
);
let browser;
try {
  for (let n = 0; n < 80; n++) {
    if (
      await fetch(origin + "/api/finds")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await delay(250);
  }
  const request = async (
    path,
    body,
    status = 200,
    cookie = "",
    useOldKey = false,
  ) => {
    const response = await fetch(origin + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: cookie,
        ...(useOldKey ? { Authorization: "Bearer " + key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    assert.equal(
      response.status,
      status,
      path + " " + JSON.stringify(data).slice(0, 200),
    );
    return {
      data,
      cache: response.headers.get("X-Feed-Cache"),
      policy: response.headers.get("Cache-Control"),
      cookie:
        response.headers
          .getSetCookie()
          .find((c) =>
            c.startsWith(
              path === "auth/start" ? "museum_nonce=" : "museum_session=",
            ),
          )
          ?.split(";")[0] || cookie,
    };
  };
  const login = async (subject, claims = {}) => {
    const start = await request("auth/start", {});
    const body = {
      credential: await credential(start.data.nonce, subject, claims),
    };
    return request("auth/google", body, 200, start.cookie);
  };
  for (const name of ["Reddit", "TikTok"]) {
    assert.equal((await request("finds?board=" + name)).data.items.length, 0);
  }
  for (const id of ["potato", "kevin", "cranberry"]) {
    assert.equal((await request("finds?id=" + id)).data.items.length, 0);
  }
  const spotlight = (await request("finds?board=Twitter&sort=featured")).data;
  assert.equal(spotlight.launch.total, 6);
  assert.equal(spotlight.items[0].id, spotlight.launch.dailyId);
  const yesterday = (
    await request(
      "finds?board=Twitter&sort=featured&offset=1&day=" +
        (spotlight.launch.day - 1),
    )
  ).data;
  assert.notEqual(yesterday.launch.dailyId, spotlight.launch.dailyId);
  assert.equal(yesterday.items[0].id, spotlight.launch.dailyId);
  await request("review", null, 404);
  await request("review", null, 404, "", true);
  await request("review", { action: "approve", id: "x" }, 404, "", true);
  for (const route of ["submit", "vote", "report", "profile"]) {
    await request(route, {}, 401);
    await request(route, {}, 401, "muhb=00000000-0000-0000-0000-000000000000");
  }
  const attempt = await request("auth/start", {});
  for (const [headers, payload, expected] of [
    [{ Origin: "https://other.example" }, "{}", 403],
    [{ "Content-Type": "text/plain" }, "{}", 403],
    [{}, "{", 400],
    [{}, "[]", 400],
    [{}, JSON.stringify({ text: "é".repeat(4096) }), 413],
  ]) {
    const response = await fetch(origin + "/api/auth/start", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...headers,
      },
      body: payload,
    });
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(response.headers.get("Set-Cookie"), null);
  }
  const fresh = {
    credential: await credential(attempt.data.nonce, "api-collector"),
  };
  await request("auth/google", fresh, 401);
  const apiAccount = await request("auth/google", fresh, 200, attempt.cookie);
  await request("auth/google", fresh, 401, attempt.cookie);
  const authenticated = apiAccount.cookie;
  for (const url of [
    "https://www.reddit.com/r/tifu/comments/2tdbig/",
    "https://www.tiktok.com/@example/video/6891234567890123456",
  ]) {
    await request("submit", { url }, 400, authenticated);
  }
  assert.equal(
    (await login("api-collector")).data.me.id,
    apiAccount.data.me.id,
  );
  assert.deepEqual(Object.keys(apiAccount.data.me).sort(), ["id", "name"]);
  const badNonce = await request("auth/start", {});
  await request("auth/google", fresh, 401, badNonce.cookie);
  await request(
    "submit",
    { url: "https://x.com/sama/status/1598038815599661056" },
    400,
    authenticated,
  );
  await request("review", null, 404, authenticated);
  await request(
    "review",
    { action: "approve", id: "x", curator: true, email: ownerClaims.email },
    404,
    authenticated,
  );
  const unverified = await login("unverified", {
    ...ownerClaims,
    email_verified: false,
  });
  await request("review", null, 404, unverified.cookie);
  const regular = await login("regular", {
    email: "someone.else@gmail.com",
    email_verified: true,
  });
  await request("review", null, 404, regular.cookie);
  const curator = await login("owner", ownerClaims);
  assert.deepEqual(Object.keys(curator.data.me).sort(), [
    "curator",
    "id",
    "name",
  ]);
  assert.equal(curator.data.me.curator, true);
  await request("review", null, 200, curator.cookie);
  const wrongSubject = await login("different-subject", ownerClaims);
  await request("review", null, 404, wrongSubject.cookie);
  const missingEmail = await login("owner");
  await request("review", null, 404, missingEmail.cookie);
  await request("auth/logout", {}, 200, curator.cookie);
  await request("review", null, 404, curator.cookie);
  const post = {
    url: "https://youtu.be/jNQXAC9IVRw",
  };
  assert.equal(
    (await request("submit", post, 409, authenticated)).data.existing,
    "zoo",
  );
  const ownerSession = (await login("owner", ownerClaims)).cookie;
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  // Simulate provider messages so tests do not depend on third-party networks.
  await page.route(/^https:\/\//, async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === "api.stackexchange.com")
      return route.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: {
          items: [
            {
              score: 42,
              content_license: "CC BY-SA 4.0",
              body:
                "<p>Text &amp; markup<img src=x onerror=alert(1)> " +
                "test ".repeat(100) +
                "end of answer</p>",
            },
          ],
        },
      });
    const message =
      u.hostname === "platform.twitter.com"
        ? {
            "twttr.embed": {
              method: "twttr.private.resize",
              params: [{ height: 365 }],
            },
          }
        : u.hostname === "www.instagram.com"
          ? JSON.stringify({ type: "MEASURE", details: { height: 510 } })
          : u.hostname === "www.youtube-nocookie.com"
            ? JSON.stringify({ event: "onReady" })
            : null;
    if (!message) return route.fulfill({ status: 403, body: "Blocked" });
    return route.fulfill({
      contentType: "text/html",
      body:
        "<script>setTimeout(()=>parent.postMessage(" +
        JSON.stringify(message) +
        ",'*'),50)</script>",
    });
  });
  await googleButton(page, "browser-collector");
  // A loaded frame with no provider callback must fall back to the excerpt.
  const silent = await browser.newPage();
  silent.setDefaultTimeout(5000);
  await silent.clock.install();
  await silent.route(/^https:\/\//, (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Fixture</p>" }),
  );
  await silent.goto(origin + "/find/candles");
  const waiting = silent.locator(
    'iframe.waiting[title="Twitter post by @dril"]',
  );
  await waiting.waitFor({ state: "attached" });
  await silent.clock.fastForward(10001);
  await waiting.waitFor({ state: "detached" });
  await silent
    .getByText(/Candles \$3,600/)
    .first()
    .waitFor();
  await silent.close();
  await page.goto(origin);
  const inlineTweet = page.locator(
    'iframe.ready[title="Twitter post by @dril"]',
  );
  await inlineTweet.waitFor();
  assert.equal((await inlineTweet.boundingBox()).height, 365);
  assert.equal(
    await inlineTweet.getAttribute("sandbox"),
    "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation",
  );
  // Only messages belonging to this frame, provider and size range count.
  await inlineTweet.evaluate(async (frame) => {
    const origin = new URL(frame.src).origin;
    const resize = (origin, source, height) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          origin,
          source,
          data: {
            "twttr.embed": {
              method: "twttr.private.resize",
              params: [{ height }],
            },
          },
        }),
      );
    resize("https://other.example", frame.contentWindow, 400);
    resize(origin, window, 410);
    resize(origin, frame.contentWindow, 2401);
    resize(origin, frame.contentWindow, 89);
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
  assert.equal((await inlineTweet.boundingBox()).height, 365);
  assert.equal(await page.locator(".demoVotes, .second span").count(), 0);
  await page.getByText("6 discoveries preserved", { exact: true }).waitFor();
  assert.equal(await page.locator(".dailyPick").count(), 1);
  assert.equal(
    await page.locator(".card:first-child .pickLabel").innerText(),
    "Today’s curator pick",
  );
  assert.equal(
    "demo_seconds" in (await request("finds?id=candles")).data.items[0],
    false,
  );
  assert.equal(
    (await request("review?view=eligible", null, 200, ownerSession)).data.items
      .length,
    0,
  );
  assert.equal(
    await page.locator(".card:has(iframe.ready) .postMetadata").count(),
    0,
  );
  const checkPlatform = async (name, count) => {
    const button = page
      .locator(".pickPlatforms")
      .getByRole("button", { name, exact: true });
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    const originals = page.getByRole("link", {
      name: "Open original on " + name,
      exact: true,
    });
    await originals.first().waitFor();
    assert.equal(await originals.count(), count);
    assert.equal(
      await page.locator(".inlinePicks .card .foot a").count(),
      count,
    );
  };
  await checkPlatform("Twitter", 2);
  assert.equal(await page.locator(".pickPlatforms button").count(), 4);
  await checkPlatform("YouTube", 2);
  await page.locator('iframe.ready[title="YouTube post by jawed"]').waitFor();
  const secondVideo = page.locator(
    'iframe.ready[title="YouTube post by Chris Bixby"]',
  );
  await secondVideo.waitFor();
  assert.equal(
    await page.locator(".card .postMetadata,.card .post").count(),
    0,
  );
  const player = await (await secondVideo.elementHandle()).contentFrame();
  await player.evaluate(() =>
    window.parent.postMessage(
      JSON.stringify({ event: "onError", info: 150 }),
      "*",
    ),
  );
  await page.getByText("How is babby formed?", { exact: true }).waitFor();
  assert.equal(await page.locator(".card iframe.ready").count(), 1);
  await checkPlatform("Instagram", 1);
  await page
    .locator('iframe.ready[title="Instagram post by @world_record_egg"]')
    .waitFor();
  await checkPlatform("Stack Exchange", 1);
  await page
    .locator(".sourcePost")
    .getByText(/Text & markup/)
    .waitFor();
  assert.equal(
    await page.locator(".sourcePost img,.inlinePicks .post").count(),
    0,
  );
  await page.getByRole("button", { name: "Read more" }).click();
  await page
    .locator(".sourcePost")
    .getByText(/end of answer/)
    .waitFor();
  await page.reload();
  await page.locator(".inlinePicks [data-brand='Stack Exchange']").waitFor();
  await page.getByRole("button", { name: "Random find" }).click();
  await page.locator("dialog").getByText("bobince", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await checkPlatform("Twitter", 2);
  await page.getByRole("button", { name: "Details for @dril" }).click();
  await page.locator("dialog iframe.ready").waitFor();
  assert.equal(
    await page.locator("dialog .postMetadata, dialog .byline").count(),
    0,
  );
  assert.equal(await page.getByText("Load embed", { exact: true }).count(), 0);
  await page.keyboard.press("Escape");
  const click = (label) =>
    page.getByRole("button", { name: label, exact: true }).first().click();
  const field = (name, v) => page.locator('[name="' + name + '"]').fill(v);
  assert.equal(await page.locator(".card p").count(), 0);
  await click("Random find");
  assert.equal(await page.getByText(/Found by|Museum curators/).count(), 0);
  await page.getByText("Open original").waitFor();
  await page.keyboard.press("Escape");
  await click("Submit a find");
  await page.getByText("Sign in to submit a find").waitFor();
  await click("Continue with Google");
  await field("url", "https://twitter.com/dril/status/384408932061417472?s=20");
  assert.equal(await page.locator("dialog input").count(), 1);
  assert.equal(await page.locator("dialog input").getAttribute("name"), "url");
  await page.getByText("This post is already in the museum.").waitFor();
  await click("View existing find");
  await page.waitForURL("**/find/candles");
  await inlineTweet.waitFor();
  await click("Submit a find");
  await field("url", post.url);
  await page.getByText("This post is already in the museum.").waitFor();
  await field("url", "https://www.instagram.com/p/TestPost/");
  assert.equal(await page.locator("dialog textarea").count(), 0);
  assert.equal(await page.locator("dialog input,dialog select").count(), 1);
  const sending = page.waitForRequest(
    (req) => req.url() === origin + "/api/submit" && req.method() === "POST",
  );
  await click("Submit for review");
  assert.deepEqual((await sending).postDataJSON(), {
    url: "https://www.instagram.com/p/TestPost/",
  });
  await click("View my nominations");
  await page.getByText("pending", { exact: true }).waitFor();
  const mine = (await page.context().cookies()).find(
    (c) => c.name === "museum_session",
  );
  assert(mine?.httpOnly);
  const cookie = "museum_session=" + mine.value;
  const id = (await request("finds?view=mine", null, 200, cookie)).data.items[0]
    .id;
  assert.equal((await request("finds?id=" + id)).data.items.length, 0);
  assert.equal(
    (await request("finds?q=https://www.instagram.com/p/TestPost/")).data.items
      .length,
    0,
  );
  await request("preview?id=" + id, null, 404);

  const waitForScreening = async (record) => {
    for (let i = 0; i < 60; i++) {
      const rows = (
        await request("review?id=" + record, null, 200, ownerSession)
      ).data.items;
      if (rows[0]?.screening !== "checking") return rows[0];
      await delay(100);
    }
    throw Error("Screening did not finish");
  };
  const flagged = await waitForScreening(id);
  assert.equal(flagged.screening, "verify");
  assert.match(flagged.check_note, /too large/);
  assert.equal(flagged.evidence, null);
  assert.match(
    (await request("submit", { url: flagged.url }, 409, authenticated)).data
      .error,
    /can’t be nominated again/,
  );
  let currentCheck = flagged.check_started;
  const review = (fields, status = 200) =>
    request(
      "review",
      { id, check_started: currentCheck, ...fields },
      status,
      ownerSession,
    );
  const approve = {
    action: "approve",
    creator: "Test",
    evidence: "Verified for integration test",
    original: "Original words from the source",
  };
  await review({ action: "approve" }, 400);
  await review({ action: "recheck" });
  const retried = await waitForScreening(id);
  assert(retried.check_started > flagged.check_started);
  await review({ action: "reject" }, 409);
  currentCheck = retried.check_started;
  await review(approve, 400);
  await review({ ...approve, creator: "", published: "2020-03-01" }, 400);
  await review({ ...approve, published: "2022-11-30" }, 400);
  await review({ ...approve, published: "2022-11-30T19:38:38.421Z" }, 400);
  await review({ ...approve, published: "2022-11-30T19:38:38.420Z" });
  const published = (await request("finds?id=" + id)).data.items[0];
  assert.equal(published.title, approve.original);
  assert.equal("demo_seconds" in published, false);
  assert.equal("note" in published, false);
  for (const key of ["screening", "check_note", "evidence", "check_started"])
    assert.equal(key in published, false);
  await page.goto(origin + "/?platform=instagram");
  await page.waitForURL(origin + "/instagram");
  await page.locator('iframe.ready[title="Instagram post by Test"]').waitFor();
  assert.equal(await page.locator(".inlinePicks .card").count(), 2);
  await page.getByText("7 discoveries preserved", { exact: true }).waitFor();
  await page.getByLabel("Sort posts").selectOption("new");
  await page
    .locator('.card:first-child iframe.ready[title="Instagram post by Test"]')
    .waitFor();
  await page.getByLabel("Sort posts").selectOption("featured");
  await page
    .locator('.card:last-child iframe.ready[title="Instagram post by Test"]')
    .waitFor();
  await page.goto(origin + "/find/" + id);
  await page.locator('iframe.ready[title="Instagram post by Test"]').waitFor();
  await page.goto(origin + "/profile");
  await page
    .locator('.publishedRecord iframe.ready[title="Instagram post by Test"]')
    .waitFor();
  await request("vote", { id, on: true }, 400, cookie);
  const vote = await request("vote", { id, on: true }, 200, authenticated);
  // Prime a new cache key with a signed-in voter. Both a different
  // account and a guest must get their own state on the same cached page.
  const endpoint = "finds?board=Instagram&sort=top";
  const memberFeed = await request(endpoint, null, 200, authenticated);
  assert.equal(memberFeed.data.items[0].id, id);
  assert.equal(memberFeed.data.items[0].voted, 1);
  assert.equal(memberFeed.data.me.id, apiAccount.data.me.id);
  assert.equal(memberFeed.policy, "private, no-store");
  await delay(2150); // outlive the short in-process copy
  const guestFeed = await request(endpoint);
  assert.equal(guestFeed.cache, "HIT");
  assert.equal(guestFeed.data.me, null);
  assert(
    guestFeed.data.items.every(
      (row) => !row.voted && row.seconds === null && !row.evidence,
    ),
  );
  const ownerFeed = await request(endpoint, null, 200, ownerSession);
  assert.equal(ownerFeed.data.me.curator, true);
  assert.equal(ownerFeed.data.items[0].voted, 0);
  assert.equal((await request(endpoint)).data.me, null);
  assert.equal(
    (await request("finds?view=mine&board=Instagram", null, 200, authenticated))
      .cache,
    null,
  );
  assert.equal((await request("review", null, 200, ownerSession)).cache, null);
  const otherDevice = await login("api-collector");
  assert.notEqual(otherDevice.cookie, authenticated);
  assert.equal(
    (await request("vote", { id, on: true }, 200, otherDevice.cookie)).data
      .seconds,
    null,
  );
  await request("auth/logout", {}, 200, otherDevice.cookie);
  await request("vote", { id, on: true }, 401, otherDevice.cookie);
  assert.equal(vote.data.seconds, null);
  assert.equal(
    (await request("finds?view=seconded", null, 200, vote.cookie)).data.items[0]
      .id,
    id,
  );
  assert.equal(
    (await request("finds?view=seconded", null, 200, cookie)).data.items.length,
    0,
  );
  assert.equal((await request("finds?view=seconded")).data.items.length, 0);
  assert.equal(
    (await request("vote", { id, on: true }, 200, vote.cookie)).data.seconds,
    null,
  );
  assert.equal(
    (await request("vote", { id, on: false }, 200, vote.cookie)).data.seconds,
    null,
  );
  const award = { action: "award", trophy: "Cup", award: "Local test award" };
  await review(award, 409);
  let lastVoter;
  for (let i = 1; i <= 5; i++) {
    lastVoter = (await login("voter-" + i)).cookie;
    // At the public threshold, two simultaneous requests from separate
    // sessions of the same identity must still create exactly one vote.
    const voters = [lastVoter];
    if (i === 5) voters.push((await login("voter-5")).cookie);
    const casts = await Promise.all(
      voters.map((session) => request("vote", { id, on: true }, 200, session)),
    );
    for (const cast of casts) {
      assert.equal(cast.data.seconds, i === 5 ? 5 : null);
      assert.equal(cast.data.voted, 1);
    }
    const record = (await request("finds?id=" + id)).data.items[0];
    assert.equal(record.seconds, i === 5 ? 5 : null);
    if (i === 4) await review(award, 409);
  }
  await page.goto(origin + "/find/" + id);
  await page.getByRole("button", { name: "Second 5", exact: true }).waitFor();
  assert.equal(
    (await request("vote", { id, on: false }, 200, lastVoter)).data.seconds,
    null,
  );
  await page.reload();
  await page.getByRole("button", { name: "Second", exact: true }).waitFor();
  await review(award, 409);
  assert.equal(
    (await request("vote", { id, on: true }, 200, lastVoter)).data.seconds,
    5,
  );
  await review(award);
  await page.goto(origin + "/profile");
  await click("Sign out");
  await page.getByText("Sign in to see your collection").waitFor();
  await request("profile", { name: "Revoked" }, 401, cookie);
  await page.goto(origin + "/hall-of-fame");
  await page.getByText("Local test award").click();
  await click("Report this find");
  await page.getByText("Sign in to report a find").waitFor();
  await click("Continue with Google");
  await click("Send report");
  await page.getByText("Report received").waitFor();
  assert.equal(
    (await request("review?view=reports", null, 200, ownerSession)).data
      .items[0].id,
    id,
  );
  const correction = {
    action: "correct",
    creator: "ConfirmedCreator",
    published: "2020-03-01",
    original: approve.original,
    evidence: "Publisher's archive",
  };
  await request("review", { id, ...correction }, 404);
  await review({ ...correction, published: "2022-12-01" }, 400);
  const ownerBrowser = await browser.newContext({
    viewport: { width: 1024, height: 850 },
  });
  const desk = await ownerBrowser.newPage();
  desk.setDefaultTimeout(6000);
  desk.on("pageerror", (e) => errors.push(e.message));
  await desk.route(/^https:\/\//, (route) =>
    route.fulfill({ status: 403, body: "Blocked" }),
  );
  await googleButton(desk, "owner", ownerClaims);
  const hidden = async (tab) => {
    assert.equal(
      await tab.locator('a[href^="/review"], [name="key"]').count(),
      0,
    );
    assert.doesNotMatch(
      await tab.locator("body").innerText(),
      /Curator desk|Moderator key|Open review queue/i,
    );
    assert.doesNotMatch(await tab.title(), /Curator desk/i);
  };
  const missing = async (tab, path) => {
    const response = await tab.goto(origin + path);
    assert.equal(response.status(), 404);
    assert.match(response.headers()["cache-control"], /no-store/);
    await tab.getByRole("heading", { name: "Page not found" }).waitFor();
    await hidden(tab);
  };
  await hidden(page);
  await missing(page, "/review?view=reports");
  await desk.goto(origin + "/profile");
  await desk.getByText("Sign in to see your collection").waitFor();
  await hidden(desk);
  await missing(desk, "/review");
  await desk.goto(origin + "/profile");
  await desk
    .getByRole("button", { name: "Sign in with Google", exact: true })
    .click();
  await desk.getByRole("button", { name: "Continue with Google" }).click();
  await desk.locator('nav a[href="/review"]').click();
  await desk.locator(".tabs").getByRole("link", { name: "Reports" }).click();
  await desk.getByRole("button", { name: "Correct this find" }).click();
  for (const name of ["creator", "published", "evidence"])
    await desk.locator('[name="' + name + '"]').fill(correction[name]);
  await desk
    .getByRole("button", { name: "Save correction and close reports" })
    .click();
  await desk.getByText("Queue clear").waitFor();
  const corrected = (await request("finds?id=" + id)).data.items[0];
  assert.equal(corrected.creator, correction.creator);
  assert.equal(corrected.published, correction.published);
  assert.equal(corrected.award, award.award);
  assert.equal(corrected.seconds, 5);
  await review(correction, 409);
  await request("report", { id, detail: "Broken link" }, 200, authenticated);
  await review({ action: "remove", reason: "Local test" });
  assert.equal((await request("finds?id=" + id)).data.items.length, 0);
  assert(!(await request(endpoint)).data.items.some((row) => row.id === id));
  await desk.goto(origin + "/review");
  await desk.getByText("Queue clear").waitFor();
  await page.goto(origin + "/profile");
  await click("Sign out");
  await page.getByText("Sign in to see your collection").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin);
  await click("Search");
  await field("q", "world_record_egg");
  await page.locator("dialog input").press("Enter");
  await page.waitForURL(origin + "/search");
  await page
    .locator('iframe.ready[title="Instagram post by @world_record_egg"]')
    .waitFor();
  await click("Second");
  await page.getByText("Sign in to second this find").waitFor();
  await click("Continue with Google");
  await page.locator(".second[aria-pressed=true]").waitFor();
  await page.reload();
  await page.locator(".second[aria-pressed=true]").waitFor();
  assert.equal(
    await page.locator(".second[aria-pressed=true] span").count(),
    0,
  );
  await page.goto(origin + "/profile");
  await page.getByRole("link", { name: "Seconded", exact: true }).click();
  await page.waitForURL(origin + "/profile/seconded");
  await page.locator(".inlinePicks .second[aria-pressed=true]").waitFor();
  await page
    .locator('iframe.ready[title="Instagram post by @world_record_egg"]')
    .waitFor();
  await page.locator(".second").click();
  await page.getByText("You haven’t seconded any finds yet.").waitFor();
  await page.goto(origin + "/search?q=2019");
  await page.waitForURL(origin + "/search");
  const search = page.locator("main input[name=q]");
  assert.equal(await search.inputValue(), "2019");
  await search.fill("world_record_egg");
  await search.press("Enter");
  await page.locator('main input[value="world_record_egg"]').waitFor();
  assert.equal(page.url(), origin + "/search");
  await page.goBack();
  await page.locator('main input[value="2019"]').waitFor();
  assert.equal(page.url(), origin + "/search");
  await page
    .locator('iframe.ready[title="Instagram post by @world_record_egg"]')
    .waitFor();
  await click("Second");
  await page.locator(".second[aria-pressed=true]").waitFor();
  await click("Menu");
  assert.equal(await page.getByText("Boards", { exact: true }).count(), 0);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  const platformTab = (name) =>
    page
      .locator(".pickPlatforms")
      .getByRole("button", { name, exact: true })
      .click();
  await platformTab("Instagram");
  assert.equal(page.url(), origin + "/instagram");
  await page
    .getByRole("button", { name: "Details for @world_record_egg", exact: true })
    .scrollIntoViewIfNeeded();
  await page
    .locator('iframe.ready[title="Instagram post by @world_record_egg"]')
    .waitFor();
  await page.locator(".inlinePicks .second[aria-pressed=true]").waitFor();
  await platformTab("Twitter");
  assert.equal(page.url(), origin + "/twitter");
  // The rotating lead card can put this embed below the lazy loading boundary.
  await page
    .getByRole("button", { name: "Details for @dril", exact: true })
    .scrollIntoViewIfNeeded();
  await inlineTweet.waitFor();
  await page.getByLabel("Sort posts").selectOption("old");
  assert.equal(page.url(), origin + "/twitter");
  await page.goBack();
  await page
    .locator('select.order:has(option[value="featured"]:checked)')
    .waitFor();
  await page.goForward();
  await page.locator('select.order:has(option[value="old"]:checked)').waitFor();
  assert.equal(page.url(), origin + "/twitter");
  await page
    .locator(
      '.card:first-child iframe.ready[title="Twitter post by @Horse_ebooks"]',
    )
    .waitFor();
  assert.equal(await page.getByText("View find", { exact: true }).count(), 0);
  await page.locator(".card:first-child .second").click();
  await page.locator(".card:first-child .second[aria-pressed=true]").waitFor();
  await platformTab("Instagram");
  await page
    .locator('iframe.ready[title="Instagram post by @world_record_egg"]')
    .waitFor();
  await platformTab("YouTube");
  await page.locator('iframe.ready[title="YouTube post by jawed"]').waitFor();
  await page
    .getByRole("button", { name: "Details for Chris Bixby", exact: true })
    .scrollIntoViewIfNeeded();
  await secondVideo.waitFor();
  await platformTab("Stack Exchange");
  assert.equal(page.url(), origin + "/stack-exchange");
  await page.locator(".inlinePicks .sourcePost").getByText("bobince").waitFor();
  assert.equal(await page.getByLabel("Sort posts").inputValue(), "old");
  await page.goto(origin + "/boards/youtube?sort=old");
  await page.waitForURL(origin + "/youtube");
  await page.reload();
  assert.equal(await page.getByLabel("Sort posts").inputValue(), "old");
  await page
    .locator(".inlinePicks .card:first-child")
    .getByRole("button", { name: "Details for jawed" })
    .waitFor();
  assert.equal(await page.locator(".inlinePicks .foot a").count(), 2);
  const sample = (await request("finds?id=zoo")).data.items[0];
  await page.route("**/api/finds**", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            ...sample,
            id: "example",
            platform: "Instagram",
            url: "https://www.instagram.com/p/ExampleTest/",
            creator: "@example",
          },
          {
            ...sample,
            id: "comment",
            url: sample.url + "&lc=abcde",
            title: "A preserved comment",
          },
        ],
      },
    }),
  );
  await page.goto(origin + "/boards");
  await page
    .locator('iframe.ready[title="Instagram post by @example"]')
    .waitFor();
  await page.locator(".sourcePost").getByText("A preserved comment").waitFor();
  assert.equal(await page.locator(".card iframe").count(), 1);
  await page.unroute("**/api/finds**");
  // Remount distant frames with the measured card height reserved.
  const tweet = (await request("finds?id=candles")).data.items[0];
  await page.route("**/api/finds**", (route) =>
    route.fulfill({
      json: {
        items: Array.from({ length: 15 }, (_, i) => ({
          ...tweet,
          id: "post-" + i,
        })),
        me: null,
      },
    }),
  );
  await page.goto(origin + "/?platform=twitter#archive");
  const topFrame = page.locator(".inlinePicks .card").first();
  await topFrame.locator("iframe.ready").waitFor();
  const beforeHeight = (await topFrame.boundingBox()).height;
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await topFrame.locator("iframe").waitFor({ state: "detached" });
  assert.equal((await topFrame.boundingBox()).height, beforeHeight);
  await topFrame.scrollIntoViewIfNeeded();
  await topFrame.locator("iframe.ready").waitFor();
  await page.unroute("**/api/finds**");
  // Exercise several pages without seeding fake entries into the real archive.
  const offsets = [];
  let refuseFirst = true;
  await page.route("**/api/finds**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const platform = params.get("board");
    const offset = Number(params.get("offset"));
    offsets.push([platform, offset]);
    if (offset === 12 && refuseFirst) {
      refuseFirst = false;
      return route.fulfill({
        status: 503,
        json: { error: "Couldn’t load more posts." },
      });
    }
    const items = Array.from({ length: offset === 24 ? 1 : 12 }, (_, i) => ({
      ...published,
      id: platform + "-" + (offset + i),
      creator: platform + "-" + (offset + i),
      platform,
      protected_music: true,
    }));
    return route.fulfill({ json: { items, me: null, more: offset < 24 } });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(origin + "/?platform=instagram");
  const cards = page.locator(".inlinePicks .card");
  const bottom = () =>
    page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await cards.nth(11).waitFor();
  await bottom();
  await click("Try again");
  await cards.nth(23).waitFor();
  await bottom();
  await cards.nth(24).waitFor();
  assert.equal(await cards.count(), 25);
  assert.deepEqual(offsets, [
    ["Instagram", 0],
    ["Instagram", 12],
    ["Instagram", 12],
    ["Instagram", 24],
  ]);
  assert.equal((await page.locator(".pickPlatforms").boundingBox()).y, 0);
  assert.equal(
    await page.getByRole("button", { name: "Load more" }).count(),
    0,
  );
  await platformTab("Twitter");
  await page
    .getByRole("button", { name: "Details for Twitter-0", exact: true })
    .waitFor();
  assert.equal(await cards.count(), 12);
  assert((await cards.first().boundingBox()).y < 400);
  await bottom();
  await cards.nth(23).waitFor();
  await click("Back to top");
  await page.waitForFunction(() => window.scrollY === 0);
  assert.equal(await cards.count(), 24);
  await page.unroute("**/api/finds**");
  await page.route("**/api/finds**", (route) =>
    route.fulfill({ status: 503, body: "Temporary outage" }),
  );
  await page.goto(origin);
  await page.getByText(/Live archive paused/).waitFor();
  await page.getByText("95 discoveries preserved", { exact: true }).waitFor();
  assert.equal(await page.locator(".card:first-child.dailyPick").count(), 1);
  await checkPlatform("Twitter", 20);
  await checkPlatform("Instagram", 35);
  assert(await page.locator(".second").first().isDisabled());
  await click("Random find");
  await page.getByText("Open original").waitFor();
  await page.keyboard.press("Escape");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width);
  }
  const linkOnly = await request(
    "submit",
    {
      url: "https://x.com/example/status/1082422165696335874",
      creator: "forged",
      published: "2000-01-01",
    },
    201,
    (await login("submitter-1")).cookie,
  );
  const nomination = (
    await request("finds?view=mine", null, 200, linkOnly.cookie)
  ).data.items[0];
  assert.equal(nomination.creator, "@example");
  assert.equal(
    nomination.published,
    new Date(Number(1082422165696335874n >> 22n) + 1288834974657).toISOString(),
  );
  const comment = await request(
    "submit",
    { url: "https://www.youtube.com/watch?v=jNQXAC9IVRw&lc=testcomment" },
    201,
    (await login("submitter-2")).cookie,
  );
  const unresolved = (
    await request("finds?view=mine", null, 200, comment.cookie)
  ).data.items[0];
  assert.equal(unresolved.creator, "");
  assert.equal(unresolved.published, null);
  assert.equal(unresolved.status, "pending");
  await waitForScreening(unresolved.id);
  const direct = await desk.goto(origin + "/review?view=verify");
  await desk.waitForURL(origin + "/review/verify");
  assert.equal(direct.status(), 200);
  assert.match(direct.headers()["cache-control"], /no-store/);
  const flaggedCard = desk
    .locator(".nomination")
    .filter({ hasText: "The video page does not identify this commenter" });
  await flaggedCard.waitFor();
  assert.equal(await desk.locator('[name="key"]').count(), 0);
  await desk.reload();
  await flaggedCard.waitFor();
  await desk.goto(origin + "/profile");
  await desk
    .locator("main")
    .getByRole("link", { name: "Curator desk" })
    .click();
  await flaggedCard.waitFor();
  await desk
    .locator(".tabs")
    .getByRole("link", { name: "Needs verification" })
    .click();
  await flaggedCard.waitFor();
  assert.equal(await desk.locator('[name="key"]').count(), 0);
  assert.equal(await desk.evaluate(() => document.body.scrollWidth), 1024);
  await desk.setViewportSize({ width: 951, height: 850 });
  assert(
    await desk.locator(".bar").evaluate((bar) => {
      const links = Array.from(bar.querySelectorAll("nav > a"));
      return (
        bar.scrollWidth <= bar.clientWidth &&
        links.every((link) => link.offsetHeight === links[0].offsetHeight)
      );
    }),
  );
  const noKey = desk.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/api/review"),
  );
  await flaggedCard
    .getByRole("button", { name: "Reject", exact: true })
    .click();
  assert.equal((await noKey).headers()["authorization"], undefined);
  await flaggedCard.waitFor({ state: "detached" });
  const otherTab = await ownerBrowser.newPage();
  otherTab.setDefaultTimeout(5000);
  await otherTab.route(/^https:\/\//, (route) => route.abort());
  await otherTab.goto(origin + "/review");
  await otherTab.getByRole("heading", { name: "Curator desk" }).waitFor();
  const restored = await ownerBrowser.newPage();
  restored.setDefaultTimeout(5000);
  await restored.addInitScript(() => {
    delete window.BroadcastChannel;
  });
  await restored.route(/^https:\/\//, (route) => route.abort());
  await restored.goto(origin + "/review");
  await restored.getByRole("heading", { name: "Curator desk" }).waitFor();
  await desk.getByRole("button", { name: "Sign out", exact: true }).click();
  await otherTab.getByRole("heading", { name: "Page not found" }).waitFor();
  await hidden(otherTab);
  await otherTab.close();
  await restored.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  await restored.getByRole("heading", { name: "Page not found" }).waitFor();
  await hidden(restored);
  await restored.close();
  await desk.waitForURL(origin + "/");
  await desk.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await hidden(desk);
  assert.equal(await desk.locator(".nomination").count(), 0);
  await missing(desk, "/review/");
  await ownerBrowser.close();
  const rejected = (await request("finds?view=mine", null, 200, comment.cookie))
    .data.items[0];
  assert.equal(rejected.status, "rejected");
  assert(rejected.reason);
  const small = await request(
    "submit",
    { url: "https://www.instagram.com/p/SmallPost/" },
    201,
    authenticated,
  );
  const screened = await waitForScreening(small.data.id);
  assert.equal(screened.screening, "ready");
  assert.equal(screened.creator, "@example");
  assert.equal(screened.status, "pending");
  assert.equal(screened.published, "2019-01-01");
  // Two collectors on the same connection have independent hourly limits.
  // Repeat withdrawals in the disposable D1 fixture so no votes accumulate.
  const limited = (await login("rate-limit-collector")).cookie;
  const withdrawal = { id: "candles", on: false };
  for (let n = 0; n < 120; n++) await request("vote", withdrawal, 200, limited);
  await request("vote", withdrawal, 429, limited);
  await request("vote", withdrawal, 200, authenticated);
  assert.deepEqual(errors, []);
  console.log("Passed isolated D1 and Chromium flows");
} finally {
  await browser?.close();
  process.kill(-server.pid, "SIGTERM");
  await delay(350);
  rmSync(folder, { recursive: true, force: true });
}
