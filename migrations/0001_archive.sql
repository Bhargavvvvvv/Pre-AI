CREATE TABLE collectors (
 id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL COLLATE NOCASE,
 secret TEXT UNIQUE, created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE finds (
 id TEXT PRIMARY KEY, source TEXT UNIQUE NOT NULL, url TEXT NOT NULL, platform TEXT NOT NULL,
 creator TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL, collector TEXT NOT NULL REFERENCES collectors(id),
 published TEXT, evidence TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','published','rejected','removed')),
 reason TEXT, featured INTEGER DEFAULT 0, seconds INTEGER NOT NULL DEFAULT 0 CHECK(seconds>=0),
 award TEXT UNIQUE COLLATE NOCASE, trophy TEXT, created INTEGER NOT NULL DEFAULT (unixepoch()),
 CHECK(status!='published' OR (published IS NOT NULL AND published<'2022-11-30T19:38:38.421Z' AND published!='2022-11-30' AND evidence IS NOT NULL))
);
CREATE INDEX recent ON finds(status,created DESC);
CREATE INDEX boards ON finds(status,platform,created DESC);
CREATE INDEX picks ON finds(status,featured DESC);
CREATE INDEX collectors_finds ON finds(collector,status);
CREATE INDEX ranking ON finds(status,seconds DESC);
CREATE TABLE seconds (find TEXT REFERENCES finds(id), collector TEXT REFERENCES collectors(id), PRIMARY KEY(find,collector));
CREATE TRIGGER seconded AFTER INSERT ON seconds BEGIN UPDATE finds SET seconds=seconds+1 WHERE id=NEW.find; END;
CREATE TRIGGER undone AFTER DELETE ON seconds BEGIN UPDATE finds SET seconds=seconds-1 WHERE id=OLD.find; END;
CREATE TABLE reports (find TEXT REFERENCES finds(id), collector TEXT REFERENCES collectors(id), detail TEXT NOT NULL, PRIMARY KEY(find,collector));
CREATE TABLE limits (bucket TEXT, window INTEGER, hits INTEGER NOT NULL, PRIMARY KEY(window,bucket));
