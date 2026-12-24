import { test } from "node:test";
import assert from "node:assert/strict";
import { authenticate, digest, getMember } from "../server/auth.ts";
import { collection, databaseBinding } from "./database.mjs";

async function sessionFixture(t) {
  const db = collection();
  t.after(() => db.close());
  let now = 1800000000;
  db.function("unixepoch", () => now);
  const address = "owner.fixture@gmail.com";
  const token = crypto.randomUUID();
  const hash = await digest(address);
  db.prepare("INSERT INTO collectors(id,name,google_sub) VALUES(?,?,?)").run(
    "curator",
    "Example",
    "test-subject",
  );
  db.prepare("INSERT INTO curator_bindings VALUES(?,?)").run(hash, "curator");
  db.prepare(
    "INSERT INTO sessions(token_hash,collector,expires,curator_for) VALUES(?,?,?,?)",
  ).run(await digest(token), "curator", now + 2, hash);
  return {
    db,
    advance: () => {
      now++;
    },
    env: { DB: databaseBinding(db), GOOGLE_CURATOR_EMAIL: address },
    req: new Request("https://museum.example/api/session", {
      headers: { Cookie: "__Host-museum_session=" + token },
    }),
  };
}

test("A session expires at the exact server deadline and reads never extend it", async (t) => {
  const { req, env, advance } = await sessionFixture(t);
  advance();
  assert.equal((await getMember(req, env)).curator, true);
  advance();
  assert.equal(await getMember(req, env), null);
  advance();
  assert.equal(await getMember(req, env), null);
});

test("Existing sessions lose curator access as soon as the configured identity is removed or changed", async (t) => {
  const { req, env } = await sessionFixture(t);
  assert.equal((await getMember(req, env)).curator, true);
  for (const value of [
    undefined,
    "",
    "someone.else@gmail.com",
    "owner.fixture@example.com",
  ]) {
    assert.deepEqual(
      await getMember(req, { ...env, GOOGLE_CURATOR_EMAIL: value }),
      { id: "curator", name: "Example" },
    );
  }
});

test("HTTPS logout revokes the stored session and expires both host-only cookies", async (t) => {
  const { req, env, db } = await sessionFixture(t);
  const headers = new Headers();
  await authenticate("auth/logout", req, env, {}, headers);
  assert.equal(await getMember(req, env), null);
  assert.equal(db.prepare("SELECT count(*) n FROM sessions").get().n, 0);
  assert.deepEqual(
    headers.getSetCookie().sort(),
    ["nonce", "session"].map(
      (key) =>
        "__Host-museum_" +
        key +
        "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure",
    ),
  );
});

test("Sign-in challenges expire at the exact deadline before verification", async (t) => {
  const { env, db, advance } = await sessionFixture(t);
  const nonce = crypto.randomUUID();
  db.prepare("INSERT INTO signin_challenges VALUES(?,unixepoch()+1)").run(
    await digest(nonce),
  );
  advance();
  const req = new Request("https://museum.example/api/auth/google", {
    headers: { Cookie: "__Host-museum_nonce=" + nonce },
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw Error("Unexpected request");
  });
  await assert.rejects(
    authenticate(
      "auth/google",
      req,
      { ...env, GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com" },
      { credential: "fixture" },
      new Headers(),
    ),
    (e) => e.status === 401,
  );
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(
    db.prepare("SELECT count(*) n FROM signin_challenges").get().n,
    1,
  );
});
