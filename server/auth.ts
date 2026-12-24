import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

const googleKeys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
export const sessionAge = 30 * 24 * 60 * 60;
const challengeAge = 300;
export type Member = { id: string; name: string; curator?: true };
export type AuthEnv = {
  DB: D1Database;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CURATOR_EMAIL?: string;
};
export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}
export async function digest(s: string) {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(s),
  );
  return Array.from(new Uint8Array(buf), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

function cookieName(req: Request, key: string) {
  return (req.url.startsWith("https:") ? "__Host-" : "") + key;
}
function readCookie(req: Request, key: string) {
  const prefix = cookieName(req, key) + "=";
  const value = req.headers
    .get("Cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(prefix))
    ?.slice(prefix.length);
  return value && /^[a-f0-9-]{36}$/.test(value) ? value : undefined;
}
function cookie(req: Request, key: string, value: string, age: number) {
  return (
    cookieName(req, key) +
    "=" +
    value +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
    age +
    (req.url.startsWith("https:") ? "; Secure" : "")
  );
}

// The address is a server-side bootstrap for a single verified Gmail
// identity. The permanent identity is the collector's unique Google subject.
function curatorAddress(env: AuthEnv) {
  const email = env.GOOGLE_CURATOR_EMAIL?.trim().toLowerCase();
  return email && /^[a-z0-9.]+@gmail\.com$/.test(email) ? email : undefined;
}

async function memberForSession(
  session: string,
  env: AuthEnv,
): Promise<Member | null> {
  const row = await env.DB.prepare(
    `SELECT c.id,c.name,b.address_hash FROM sessions s
     JOIN collectors c ON c.id=s.collector
     LEFT JOIN curator_bindings b ON b.address_hash=s.curator_for AND b.collector=s.collector
     WHERE s.token_hash=? AND s.expires>unixepoch() AND c.google_sub IS NOT NULL`,
  )
    .bind(await digest(session))
    .first<{ id: string; name: string; address_hash: string | null }>();
  if (!row) return null;
  const member: Member = { id: row.id, name: row.name };
  const allowed = curatorAddress(env);
  if (
    allowed &&
    row.address_hash &&
    row.address_hash === (await digest(allowed))
  )
    member.curator = true;
  return member;
}

export async function getMember(req: Request, env: AuthEnv) {
  const session = readCookie(req, "museum_session");
  return session ? memberForSession(session, env) : null;
}

export async function verifyGoogle(
  token: string,
  clientId: string,
  nonce: string,
  keys: JWTVerifyGetKey = googleKeys,
) {
  const { payload } = await jwtVerify(token, keys, {
    algorithms: ["RS256"],
    issuer: ["accounts.google.com", "https://accounts.google.com"],
    audience: clientId,
    requiredClaims: ["sub", "exp", "iat", "nonce"],
    maxTokenAge: challengeAge,
    clockTolerance: 5,
  });
  if (
    payload.nonce !== nonce ||
    payload.aud !== clientId ||
    (payload.azp !== undefined && payload.azp !== clientId) ||
    typeof payload.sub !== "string" ||
    !/^[\x21-\x7e]{1,255}$/.test(payload.sub)
  )
    throw new Error("Invalid Google identity.");
  return {
    subject: payload.sub,
    verifiedEmail:
      payload.email_verified === true && typeof payload.email === "string"
        ? payload.email.toLowerCase()
        : undefined,
  };
}

export async function authenticate(
  route: string,
  req: Request,
  env: AuthEnv,
  body: Record<string, unknown>,
  headers: Headers,
) {
  const db = env.DB;
  const previous = readCookie(req, "museum_session");
  const nonceCookie = readCookie(req, "museum_nonce");
  if (route === "auth/logout") {
    // End only this browser's session and any unfinished sign-in together.
    const revoke: D1PreparedStatement[] = [];
    if (previous)
      revoke.push(
        db
          .prepare("DELETE FROM sessions WHERE token_hash=?")
          .bind(await digest(previous)),
      );
    if (nonceCookie)
      revoke.push(
        db
          .prepare("DELETE FROM signin_challenges WHERE nonce_hash=?")
          .bind(await digest(nonceCookie)),
      );
    if (revoke.length) await db.batch(revoke);
    headers.append("Set-Cookie", cookie(req, "museum_session", "", 0));
    headers.append("Set-Cookie", cookie(req, "museum_nonce", "", 0));
    return { me: null };
  }
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId || !/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId))
    throw new AuthError(
      "Google sign-in hasn’t been configured for this museum yet.",
      503,
    );
  if (route === "auth/start") {
    const nonce = crypto.randomUUID();
    await db.batch([
      db.prepare("DELETE FROM signin_challenges WHERE expires<=unixepoch()"),
      db.prepare("DELETE FROM sessions WHERE expires<=unixepoch()"),
      ...(nonceCookie
        ? [
            db
              .prepare("DELETE FROM signin_challenges WHERE nonce_hash=?")
              .bind(await digest(nonceCookie)),
          ]
        : []),
      db
        .prepare("INSERT INTO signin_challenges VALUES(?,unixepoch()+?)")
        .bind(await digest(nonce), challengeAge),
    ]);
    headers.append(
      "Set-Cookie",
      cookie(req, "museum_nonce", nonce, challengeAge),
    );
    return { clientId, nonce };
  }
  const nonce = nonceCookie;
  const invalid = new AuthError(
    "Google couldn’t verify this sign-in. Please try again.",
  );
  if (
    !nonce ||
    typeof body.credential !== "string" ||
    body.credential.length > 7500
  )
    throw invalid;
  const claimed = await db
    .prepare(
      "DELETE FROM signin_challenges WHERE nonce_hash=? AND expires>unixepoch() RETURNING nonce_hash",
    )
    .bind(await digest(nonce))
    .first();
  headers.append("Set-Cookie", cookie(req, "museum_nonce", "", 0));
  if (!claimed) throw invalid;
  const { subject, verifiedEmail } = await verifyGoogle(
    body.credential,
    clientId,
    nonce,
  ).catch(() => {
    throw invalid;
  });
  // The unique subject and the existing (find,collector) primary key make
  // separate browsers and simultaneous logins converge on a single vote.
  const id = crypto.randomUUID(),
    session = crypto.randomUUID();
  const allowed = curatorAddress(env);
  const grant =
    allowed && allowed === verifiedEmail ? await digest(allowed) : null;
  await db.batch([
    db
      .prepare(
        "INSERT INTO collectors(id,name,google_sub) VALUES(?,?,?) ON CONFLICT(google_sub) DO NOTHING",
      )
      .bind(id, "Digger_" + id.slice(0, 12).replace("-", ""), subject),
    ...(grant
      ? [
          db
            .prepare(
              `INSERT INTO curator_bindings(address_hash,collector)
       SELECT ?,id FROM collectors WHERE google_sub=?
       ON CONFLICT(address_hash) DO NOTHING`,
            )
            .bind(grant, subject),
        ]
      : []),
    db
      .prepare(
        `INSERT INTO sessions(token_hash,collector,expires,curator_for)
       SELECT ?,c.id,unixepoch()+?,b.address_hash FROM collectors c
       LEFT JOIN curator_bindings b ON b.collector=c.id AND b.address_hash=?
       WHERE c.google_sub=?`,
      )
      .bind(await digest(session), sessionAge, grant, subject),
    ...(previous
      ? [
          db
            .prepare("DELETE FROM sessions WHERE token_hash=?")
            .bind(await digest(previous)),
        ]
      : []),
  ]);
  headers.append(
    "Set-Cookie",
    cookie(req, "museum_session", session, sessionAge),
  );
  return { me: await memberForSession(session, env) };
}
