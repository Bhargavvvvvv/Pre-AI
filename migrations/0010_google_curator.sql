-- Only a verified, configured address can establish a binding. Never
-- reassign it to a second Google subject with the same claimed address.
CREATE TABLE curator_bindings (
  address_hash TEXT PRIMARY KEY NOT NULL,
  collector TEXT NOT NULL REFERENCES collectors(id)
);
ALTER TABLE sessions ADD COLUMN curator_for TEXT REFERENCES curator_bindings(address_hash);
