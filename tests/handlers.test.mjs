import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequest as api } from "../functions/api/[[path]].ts";
import { onRequest as desk } from "../functions/review/[[path]].ts";
import { digest } from "../server/auth.ts";
import { list } from "../src/api.ts";
import { collection, databaseBinding } from "./database.mjs";

const origin = "https://museum.example";

test("Private views never use the public fallback when the API is offline", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    requests.push(path);
    if (path === "/opening.json") return Response.json([]);
    assert.equal(init.mode, "same-origin");
    assert.equal(init.redirect, "error");
    throw new Error("Offline fixture");
  });
  for (const view of ["mine", "seconded", "pending"]) {
    await assert.rejects(
      list(new URLSearchParams({ view }), { review: view === "pending" }),
      /No connection/,
    );
  }
  assert.equal(requests.includes("/opening.json"), false);
  const guest = await list(new URLSearchParams(), { review: false });
  assert.equal(guest.offline, true);
  assert.equal(guest.me, null);
  assert.equal(requests.at(-1), "/opening.json");
});

async function setup(t) {
  const db = collection();
  t.after(() => db.close());
  const env = {
    DB: databaseBinding(db),
    GOOGLE_CURATOR_EMAIL: "owner.fixture@gmail.com",
    GOOGLE_CLIENT_ID: "fixture.apps.googleusercontent.com",
    ADMIN_KEY: crypto.randomUUID(),
  };
  async function login(id, curator = false) {
    const token = crypto.randomUUID();
    const hash = curator ? await digest(env.GOOGLE_CURATOR_EMAIL) : null;
    db.prepare("INSERT INTO collectors(id,name,google_sub) VALUES(?,?,?)").run(
      id,
      id,
      "fixture-" + id,
    );
    if (hash)
      db.prepare("INSERT INTO curator_bindings VALUES(?,?)").run(hash, id);
    db.prepare(
      "INSERT INTO sessions(token_hash,collector,expires,curator_for) VALUES(?,?,unixepoch()+500,?)",
    ).run(await digest(token), id, hash);
    return "__Host-museum_session=" + token;
  }
  async function call(path, cookie = "", body, status = 200, headers = {}) {
    const tasks = [];
    const response = await api({
      request: new Request(origin + "/api/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          Cookie: cookie,
          Origin: origin,
          "Content-Type": "application/json",
          ...headers,
        },
        body: body && JSON.stringify(body),
      }),
      env,
      waitUntil: (task) => tasks.push(task),
    });
    await Promise.all(tasks);
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.match(
      response.headers.get("Content-Security-Policy"),
      /default-src 'none'/,
    );
    return response.json();
  }
  return { db, env, login, call };
}

test("Direct curator pages match the static shell policy and stay private", async (t) => {
  const { env, login, call } = await setup(t);
  const owner = await login("owner", true);
  const reader = await login("reader");
  const rules = readFileSync("public/_headers", "utf8").split("/assets/*")[0];
  const visit = (cookie, method = "GET") =>
    desk({
      request: new Request(origin + "/review", {
        method,
        headers: { Cookie: cookie },
      }),
      env,
      next: async () =>
        new Response("shell", { headers: { "Content-Type": "text/html" } }),
    });
  const result = await visit(owner);
  assert.equal(await result.text(), "shell");
  for (const line of rules.trim().split("\n").slice(1)) {
    const [header, ...value] = line.trim().split(": ");
    assert.equal(result.headers.get(header), value.join(": "), header);
  }
  assert.equal(result.headers.get("Cache-Control"), "private, no-store");
  for (const cookie of ["", reader]) {
    const hidden = await visit(cookie);
    assert.equal(hidden.status, 404);
    assert.equal(hidden.headers.get("Cache-Control"), "private, no-store");
    await call("review", cookie, undefined, 404);
    await call("review", cookie, { id: "fixture", action: "approve" }, 404);
  }
  assert.equal((await visit(owner, "POST")).status, 404);
  delete env.GOOGLE_CURATOR_EMAIL;
  assert.equal((await visit(owner)).status, 404);
});

test("Replacing a challenge and logging out revoke only this browser's credentials", async (t) => {
  const { call, db, login } = await setup(t);
  const reader = await login("reader");
  const other = await call("auth/start", "", {});
  const first = await call("auth/start", reader, {});
  const withNonce = (nonce) => reader + "; __Host-museum_nonce=" + nonce;
  const second = await call("auth/start", withNonce(first.nonce), {});
  const pending = db.prepare("SELECT nonce_hash FROM signin_challenges");
  assert.deepEqual(
    new Set(pending.all().map((row) => row.nonce_hash)),
    new Set([await digest(other.nonce), await digest(second.nonce)]),
  );
  await call("auth/logout", withNonce(second.nonce), {});
  assert.equal((await call("session", reader)).me, null);
  assert.deepEqual(
    pending.all().map((row) => row.nonce_hash),
    [await digest(other.nonce)],
  );
  await call("auth/logout", withNonce(second.nonce), {});
});

test("Only explicit votes change counts and personalization never enters the shared feed", async (t) => {
  const { call, login, db } = await setup(t);
  const reader = await login("reader");
  const feed = "finds?board=Twitter&sort=featured";
  const { id } = (await call(feed)).items[0];
  await call("vote", "", { id, on: true }, 401);
  await call("vote", reader, { id, on: true }, 403, {
    Origin: "https://another.example",
  });
  await call("vote", reader, { id, on: true }, 403, {
    "Content-Type": "text/plain",
  });
  await call("vote", reader, { id, on: true });
  await call("vote", reader, { id, on: true });
  for (const on of [undefined, null, "false", 0])
    await call("vote", reader, { id, on }, 400);
  const total = () =>
    db.prepare("SELECT seconds FROM finds WHERE id=?").get(id).seconds;
  assert.equal(total(), 1);
  assert.equal((await call(feed, reader)).items[0].voted, 1);
  const guest = await call(feed);
  assert.equal(guest.me, null);
  assert.equal(guest.items[0].voted, 0);
  assert.equal(guest.items[0].seconds, null);
  assert.equal("evidence" in guest.items[0], false);
  await call("vote", reader, { id, on: false });
  assert.equal(total(), 0);
});

test("Account writes require the rate-limit secret while browsing and logout stay available", async (t) => {
  const { env, call, login } = await setup(t);
  const reader = await login("reader");
  delete env.ADMIN_KEY;
  await call("auth/start", "", {}, 503);
  await call("profile", reader, { name: "alias" }, 503);
  assert((await call("finds")).items.length);
  await call("auth/logout", reader, {});
  assert.equal((await call("session", reader)).me, null);
});

test("Pending decisions use the latest check and private duplicate replies omit review state", async (t) => {
  const { call, db, login } = await setup(t);
  const reader = await login("reader");
  const owner = await login("owner", true);
  const url = "https://www.instagram.com/p/TestFixture/";
  const id = "nomination";
  db.prepare(
    "INSERT INTO finds(id,source,url,platform,creator,title,note,collector,published,screening,check_started,evidence) VALUES(?,?,?,'Instagram','user','title','','reader','2019-01-01','ready',123,'fixture')",
  ).run(id, "ig:TestFixture", url);
  const duplicate = () => call("submit", owner, { url }, 409);
  const pending = await duplicate();
  assert.equal("existing" in pending, false);
  assert.deepEqual((await call("finds?id=" + id)).items, []);
  assert.equal((await call("finds?view=mine", reader)).items[0].id, id);
  assert.deepEqual((await call("finds?view=mine", owner)).items, []);
  for (const action of ["approve", "recheck", "verify", "reject"]) {
    for (const check_started of [undefined, 122])
      await call("review", owner, { id, action, check_started }, 409);
  }
  await call("review", owner, { id, action: "verify", check_started: 123 });
  await call("review", owner, { id, action: "reject", check_started: 123 });
  assert.deepEqual(await duplicate(), pending);
  assert.equal(
    (await call("finds?view=mine", reader)).items[0].status,
    "rejected",
  );
});

test("Only a curator can publish a pre-cutoff find, resolve reports and award five distinct votes", async (t) => {
  const { call, login } = await setup(t);
  const reader = await login("reader");
  const owner = await login("owner", true);
  const url = "https://www.youtube.com/watch?v=jNQXAC9IVRw&lc=fixture123";
  const { id } = await call("submit", reader, { url }, 201);
  const current = (await call("review?id=" + id, owner)).items[0];
  const approve = {
    id,
    action: "approve",
    creator: "Test author",
    published: "2022-11-30T19:38:38.420Z",
    check_started: current.check_started,
    confirmed: true,
  };
  await call("review", reader, approve, 404);
  await call(
    "review",
    owner,
    { ...approve, published: "2022-11-30T19:38:38.421Z" },
    400,
  );
  await call("review", owner, approve);
  assert.equal((await call("submit", reader, { url }, 409)).existing, id);
  await call("vote", reader, { id, on: true }, 400);
  const award = { id, action: "award", trophy: "Star", award: "Fixture award" };
  const cookie = await login("reporter");
  await call("report", cookie, { id, detail: "Private report" });
  const queue = "review?view=reports&id=" + id;
  assert.equal((await call(queue, owner)).items[0].reports, "Private report");
  const publicItem = (await call("finds?id=" + id)).items[0];
  assert.equal("reports" in publicItem, false);
  assert.equal("evidence" in publicItem, false);
  await call("review", owner, { id, action: "dismiss" });
  assert.equal((await call(queue, owner)).items.length, 0);
  for (let n = 0; n < 4; n++)
    await call("vote", await login("user" + n), { id, on: true });
  await call("review", owner, award, 409);
  await call("vote", cookie, { id, on: true });
  await call("review", cookie, award, 404);
  await call("review", owner, award);
  assert.equal(
    (await call("finds?view=hall&id=" + id)).items[0].award,
    award.award,
  );
  await call("review", owner, {
    id,
    action: "remove",
    reason: "Fixture removal",
  });
  assert.deepEqual((await call("finds?id=" + id)).items, []);
});
