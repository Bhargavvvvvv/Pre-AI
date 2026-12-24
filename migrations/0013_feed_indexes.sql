-- Keep page reads in display order, including ties. Limit indexes to public rows.
CREATE INDEX feed_featured ON finds(platform,featured DESC,created DESC,id)
  WHERE status='published';
CREATE INDEX feed_new ON finds(platform,created DESC,featured DESC,id)
  WHERE status='published';
CREATE INDEX feed_old ON finds(platform,published,id)
  WHERE status='published';
CREATE INDEX feed_top ON finds(platform,seconds DESC,created DESC,id)
  WHERE status='published';
CREATE INDEX hall_new ON finds(created DESC,featured DESC,id)
  WHERE status='published' AND award IS NOT NULL;

-- Keep the homepage total correct transactionally, even for direct imports.
CREATE TABLE archive_total (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  total INTEGER NOT NULL CHECK(total>=0)
);
INSERT INTO archive_total SELECT 1,count(*) FROM finds WHERE status='published';
CREATE TRIGGER count_public_insert AFTER INSERT ON finds
WHEN NEW.status='published' BEGIN
  UPDATE archive_total SET total=total+1 WHERE singleton=1;
END;
CREATE TRIGGER count_public_delete AFTER DELETE ON finds
WHEN OLD.status='published' BEGIN
  UPDATE archive_total SET total=total-1 WHERE singleton=1;
END;
CREATE TRIGGER count_public_change AFTER UPDATE OF status ON finds
WHEN OLD.status<>NEW.status AND (OLD.status='published' OR NEW.status='published') BEGIN
  UPDATE archive_total SET total=total+CASE NEW.status WHEN 'published' THEN 1 ELSE -1 END WHERE singleton=1;
END;
