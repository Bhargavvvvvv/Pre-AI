-- Embeds are automatic for supported public links. Legacy preview flags no
-- longer drive rendering. Keep music restrictions separate from availability.
ALTER TABLE finds ADD COLUMN protected_music INTEGER NOT NULL DEFAULT 0 CHECK(protected_music IN (0,1));
UPDATE finds SET protected_music=1 WHERE source='tt:6876424179084709126';
