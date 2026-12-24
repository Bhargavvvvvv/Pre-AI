ALTER TABLE finds ADD COLUMN preview INTEGER NOT NULL DEFAULT 0 CHECK(preview IN (0,1));
UPDATE finds SET preview=1 WHERE id IN ('candles','potato','zoo','egg','everything','kevin');
