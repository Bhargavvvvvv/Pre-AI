import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import {
  boards,
  parseSource,
  secondsNeeded,
  checkDate,
} from "../shared/archive.ts";

function collection() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("migrations/" + file, "utf8"));
  return db;
}

test("The live seed and public snapshot have 20 distinct, sourced finds per platform", () => {
  const db = collection();
  const records = db
    .prepare("SELECT * FROM finds WHERE status='published'")
    .all();
  const json = JSON.parse(readFileSync("public/opening.json", "utf8"));
  assert.equal(json.length, 120);
  assert.equal(records.length, json.length);
  for (const platform of boards)
    assert.equal(records.filter((i) => i.platform === platform).length, 20);
  for (const row of records) {
    assert.equal(parseSource(row.url).key, row.source);
    assert(row.evidence && row.creator && row.title);
    assert(row.demo_seconds > 0 && row.seconds === 0);
    checkDate(row.published);
    if (row.platform === "Stack Exchange")
      assert.match(row.source_license, /^[234]\.0$/);
    const item = json.find((i) => i.id === row.id);
    assert(item);
    assert.equal("demo_seconds" in item, false);
    for (const field of [
      "url",
      "creator",
      "title",
      "published",
      "source_license",
      "seconds",
    ])
      assert.equal(item[field], row[field]);
  }
  db.close();
});
test("Demo votes never create collectors, community votes, or Hall candidates", () => {
  const db = collection();
  assert.equal(db.prepare("SELECT count(*) n FROM collectors").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM seconds").get().n, 0);
  const candidateCount = () =>
    db
      .prepare(
        "SELECT count(*) n FROM finds WHERE status='published' AND award IS NULL AND seconds>=?",
      )
      .get(secondsNeeded).n;
  assert.equal(candidateCount(), 0);
  const row = db
    .prepare(
      "SELECT id,demo_seconds FROM finds WHERE award IS NULL AND demo_seconds>? LIMIT 1",
    )
    .get(secondsNeeded);
  for (let i = 1; i <= secondsNeeded; i++) {
    db.prepare("INSERT INTO collectors(id,name) VALUES (?,?)").run(
      "test-" + i,
      "test-" + i,
    );
    db.prepare("INSERT INTO seconds VALUES(?,?)").run(row.id, "test-" + i);
    assert.equal(candidateCount(), i === secondsNeeded ? 1 : 0);
  }
  db.prepare("DELETE FROM seconds WHERE find=? AND collector='test-1'").run(
    row.id,
  );
  assert.equal(candidateCount(), 0);
  assert.equal(
    db.prepare("SELECT demo_seconds FROM finds WHERE id=?").get(row.id)
      .demo_seconds,
    row.demo_seconds,
  );
  assert.throws(
    () =>
      db.prepare("UPDATE finds SET collector='test-1' WHERE id=?").run(row.id),
    /CHECK/,
  );
  db.close();
});
