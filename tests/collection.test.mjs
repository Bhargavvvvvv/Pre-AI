import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import {
  boards,
  parseSource,
  secondsNeeded,
  publicSeconds,
  utcDay,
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

test("The snapshot matches every published opening find", () => {
  const db = collection();
  const records = db
    .prepare("SELECT * FROM finds WHERE status='published'")
    .all();
  const json = JSON.parse(readFileSync("public/opening.json", "utf8"));
  assert.equal(json.length, 104);
  assert.equal(records.length, json.length);
  for (const platform of boards)
    assert.equal(
      records.filter((i) => i.platform === platform).length,
      ["Twitter", "Reddit"].includes(platform) ? 12 : 20,
    );
  for (const row of records) {
    assert.equal(parseSource(row.url).key, row.source);
    assert(row.evidence && row.creator && row.title);
    assert.equal(row.seconds, 0);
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

test("Launch mode rotates every platform at midnight UTC and hides small counts", () => {
  const db = collection();
  for (const n of [null, 0, 1, 2, 3, 4]) assert.equal(publicSeconds(n), null);
  for (const n of [5, 6, 104]) assert.equal(publicSeconds(n), n);
  const day = utcDay(Date.parse("2026-01-01T00:00:00Z"));
  assert.equal(utcDay(Date.parse("2025-12-31T23:59:59.999Z")), day - 1);
  for (const platform of boards) {
    const choices = db
      .prepare(
        "SELECT id FROM finds WHERE status='published' AND platform=? AND featured>0 ORDER BY id",
      )
      .all(platform);
    assert(choices.length >= 2);
    const pick = (d) => choices[d % choices.length].id;
    assert.notEqual(pick(day), pick(day - 1));
    assert.equal(pick(day), pick(day + choices.length));
  }
  db.close();
});

test("Published totals follow imports, status changes, removals and deletes", () => {
  const db = collection();
  const total = () => db.prepare("SELECT total FROM archive_total").get().total;
  assert.equal(total(), 104);
  db.exec("UPDATE finds SET status='removed' WHERE id='candles'");
  assert.equal(total(), 103);
  db.exec("UPDATE finds SET status='published' WHERE id='candles'");
  db.exec("UPDATE finds SET status='published' WHERE id='candles'");
  assert.equal(total(), 104);
  db.exec("CREATE TEMP TABLE saved AS SELECT * FROM finds WHERE id='candles'");
  db.exec("DELETE FROM finds WHERE id='candles'");
  assert.equal(total(), 103);
  db.exec("INSERT INTO finds SELECT * FROM saved");
  assert.equal(total(), 104);
  db.close();
});

test("The Reddit and X refresh retires old selections and keeps the original four", () => {
  const db = collection();
  const live = db
    .prepare(
      "SELECT id,source,award,demo_seconds FROM finds WHERE platform IN ('Reddit','Twitter') AND status='published'",
    )
    .all();
  const keep = ["candles", "everything", "kevin", "potato"];
  assert.deepEqual(
    live
      .filter((row) => keep.includes(row.id))
      .map((row) => row.id)
      .sort(),
    keep,
  );
  assert.deepEqual(
    live
      .filter((row) => row.award)
      .map((row) => row.id)
      .sort(),
    ["candles", "potato"],
  );
  const additions = live.filter((row) => !keep.includes(row.id));
  assert(additions.every((row) => row.demo_seconds === 0));
  assert.deepEqual(
    additions.map((row) => row.source).sort(),
    [
      "r:ki6fnd",
      "r:aqk9la",
      "r:3im341",
      "r:7jbzcf",
      "r:bjd41e",
      "r:bmazsz",
      "r:rfwgmc",
      "r:ca7bdz",
      "r:v1tilh",
      "rc:c7qyp13",
      "x:992289990083166210",
      "x:844308362070151168",
      "x:933938231472771072",
      "x:361282749086175234",
      "x:921103567771131904",
      "x:1067110126123794432",
      "x:1080665226410889217",
      "x:329768040235413504",
      "x:134787490526658561",
      "x:1082422165696335873",
    ].sort(),
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) n FROM finds WHERE collector='museum' AND status='removed' AND platform IN ('Reddit','Twitter')",
      )
      .get().n,
    36,
  );
  db.close();
});
