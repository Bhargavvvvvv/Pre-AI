import { test } from "node:test";
import assert from "node:assert/strict";
import { createLocalJWKSet, generateKeyPair, exportJWK, SignJWT } from "jose";
import { verifyGoogle, authenticate } from "../server/auth.ts";

const pair = await generateKeyPair("RS256");
const keys = createLocalJWKSet({
  keys: [{ ...(await exportJWK(pair.publicKey)), kid: "fixture" }],
});
const client = "tests.apps.googleusercontent.com";
const now = Math.floor(Date.now() / 1000);
function sign(overrides = {}, key = pair.privateKey, alg = "RS256") {
  return new SignJWT({
    aud: client,
    iss: "https://accounts.google.com",
    sub: "collector",
    iat: now,
    exp: now + 3600,
    nonce: "challenge",
    ...overrides,
  })
    .setProtectedHeader({ alg, kid: "fixture" })
    .sign(key);
}
test("A signed Google credential must belong to this client and current login", async () => {
  assert.equal(
    (await verifyGoogle(await sign(), client, "challenge", keys)).subject,
    "collector",
  );
  for (const change of [
    { iss: "https://invalid.example" },
    { aud: "other-client" },
    { azp: "other-client" },
    { nonce: "other" },
    { exp: now - 600 },
    { iat: now - 600 },
    { sub: "" },
    { sub: 123 },
    { sub: ["collector"] },
    { exp: undefined },
    { nonce: undefined },
  ]) {
    const token = await sign(change);
    await assert.rejects(verifyGoogle(token, client, "challenge", keys));
  }
  const other = await generateKeyPair("RS256");
  await assert.rejects(
    verifyGoogle(await sign({}, other.privateKey), client, "challenge", keys),
  );
});
test("Google sign-in requires RS256 even for a valid alternate fixture signature", async () => {
  const alternate = await generateKeyPair("ES256");
  const alternateKeys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(alternate.publicKey)), kid: "fixture" }],
  });
  const token = await sign({}, alternate.privateKey, "ES256");
  await assert.rejects(
    verifyGoogle(token, client, "challenge", alternateKeys),
    {
      code: "ERR_JOSE_ALG_NOT_ALLOWED",
    },
  );
});
test("Missing client configuration disables sign-in", async () => {
  await assert.rejects(
    authenticate(
      "auth/start",
      new Request("https://museum.example/api/auth/start"),
      {},
      {},
      new Headers(),
    ),
    (e) => e.status === 503,
  );
});

test("Only a verified email from the signed Google token is eligible", async () => {
  for (const verified of [false, undefined, "true", 1, true]) {
    const identity = await verifyGoogle(
      await sign({ email: "Curator.Test@gmail.com", email_verified: verified }),
      client,
      "challenge",
      keys,
    );
    assert.equal(
      identity.verifiedEmail,
      verified === true ? "curator.test@gmail.com" : undefined,
    );
  }
});
