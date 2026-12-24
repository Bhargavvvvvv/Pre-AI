-- Google subjects are private. Public collector IDs and names stay pseudonymous.
ALTER TABLE collectors ADD COLUMN google_sub TEXT;
CREATE UNIQUE INDEX google_identity ON collectors(google_sub);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  collector TEXT NOT NULL REFERENCES collectors(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires);
CREATE TABLE signin_challenges (
  nonce_hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);
CREATE INDEX challenge_expiry ON signin_challenges(expires);
