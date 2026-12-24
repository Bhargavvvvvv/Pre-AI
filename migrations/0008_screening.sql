-- Publication is still a separate, authenticated decision. The start time
-- identifies a specific attempt so a late response cannot undo a new check.
ALTER TABLE finds ADD COLUMN screening TEXT CHECK(screening IN ('checking','ready','verify','ineligible'));
ALTER TABLE finds ADD COLUMN check_started INTEGER;
ALTER TABLE finds ADD COLUMN checked_at INTEGER;
ALTER TABLE finds ADD COLUMN check_note TEXT;
ALTER TABLE finds ADD COLUMN embed_check TEXT;
UPDATE finds SET screening='checking' WHERE status='pending';
CREATE INDEX review_queue ON finds(status,screening,created);
