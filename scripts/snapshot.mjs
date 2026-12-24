import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

// Recreate the public fallback from the curated migrations only. Never copy
// visitor submissions, sessions or live vote totals from a deployed database.
const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations")
  .filter((f) => f.endsWith(".sql"))
  .sort())
  db.exec(readFileSync("migrations/" + file, "utf8"));
const items = db
  .prepare(
    `SELECT f.id,url,platform,creator,title,collector,published,status,featured,
      protected_music,seconds,demo_seconds,source_license,award,trophy,name,0 as voted
      FROM finds f JOIN collectors c ON c.id=f.collector
      WHERE f.status='published' AND f.collector='museum'
      ORDER BY f.featured DESC,f.id`,
  )
  .all();
writeFileSync("public/opening.json", JSON.stringify(items));
db.close();
