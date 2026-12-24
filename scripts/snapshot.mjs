import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
const db = new DatabaseSync(":memory:");
for (const file of [
  "0001_archive",
  "0002_opening",
  "0003_kevin",
  "0004_previews",
  "0005_originals",
  "0006_seconded",
  "0007_automatic_embeds",
])
  db.exec(readFileSync("migrations/" + file + ".sql", "utf8"));
const items = db
  .prepare(
    "SELECT f.id,url,platform,creator,title,collector,published,status,featured,protected_music,seconds,award,trophy,name,0 as voted FROM finds f JOIN collectors c ON c.id=f.collector WHERE f.status='published' ORDER BY featured DESC",
  )
  .all();
writeFileSync("public/opening.json", JSON.stringify(items));
