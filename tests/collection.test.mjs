import { test } from "node:test";
import assert from "node:assert/strict";
import { collection } from "./database.mjs";
import { readFileSync } from "node:fs";
import {
  boards,
  parseSource,
  secondsNeeded,
  publicSeconds,
  utcDay,
  checkDate,
  cutoff,
} from "../shared/archive.ts";

test("The database enforces the publication cutoff even without the API", (t) => {
  const db = collection();
  t.after(() => db.close());
  const change = db.prepare(
    "UPDATE finds SET published=? WHERE id='candles' AND status='published'",
  );
  for (const date of [null, cutoff.slice(0, 10), cutoff, "2023-01-01"]) {
    assert.throws(() => change.run(date), /CHECK constraint failed/);
  }
  assert.equal(change.run("2022-11-30T19:38:38.420Z").changes, 1);
});

test("The snapshot matches every published opening find", () => {
  const db = collection();
  const records = db
    .prepare("SELECT * FROM finds WHERE status='published'")
    .all();
  const json = JSON.parse(readFileSync("public/opening.json", "utf8"));
  assert.equal(json.length, 95);
  assert.equal(records.length, json.length);
  for (const platform of boards)
    assert.equal(
      records.filter((i) => i.platform === platform).length,
      { Twitter: 20, Instagram: 35, YouTube: 20, "Stack Exchange": 20 }[
        platform
      ],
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
    assert.deepEqual(
      Object.keys(item).sort(),
      [
        "id",
        "url",
        "platform",
        "creator",
        "title",
        "collector",
        "published",
        "status",
        "featured",
        "protected_music",
        "seconds",
        "source_license",
        "award",
        "trophy",
        "name",
        "voted",
      ].sort(),
    );
    assert.equal(item.collector, "museum");
    assert.equal(item.status, "published");
    assert.equal(item.voted, 0);
    assert.equal("demo_seconds" in item, false);
    for (const field of [
      "url",
      "creator",
      "title",
      "published",
      "featured",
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
  assert.equal(total(), 95);
  db.exec("UPDATE finds SET status='removed' WHERE id='candles'");
  assert.equal(total(), 94);
  db.exec("UPDATE finds SET status='published' WHERE id='candles'");
  db.exec("UPDATE finds SET status='published' WHERE id='candles'");
  assert.equal(total(), 95);
  db.exec("CREATE TEMP TABLE saved AS SELECT * FROM finds WHERE id='candles'");
  db.exec("DELETE FROM finds WHERE id='candles'");
  assert.equal(total(), 94);
  db.exec("INSERT INTO finds SELECT * FROM saved");
  assert.equal(total(), 95);
  db.close();
});

test("Retired platforms leave no public finds or awards", () => {
  const db = collection();
  assert.deepEqual(boards, [
    "Twitter",
    "Instagram",
    "YouTube",
    "Stack Exchange",
  ]);
  const retired = db
    .prepare("SELECT status FROM finds WHERE platform IN ('Reddit','TikTok')")
    .all();
  assert(
    retired.length > 0 && retired.every((row) => row.status === "removed"),
  );
  assert.deepEqual(
    db
      .prepare(
        "SELECT id FROM finds WHERE status='published' AND award IS NOT NULL ORDER BY id",
      )
      .all()
      .map((row) => row.id),
    ["candles", "egg"],
  );
  db.close();
});

test("Instagram rotates the pop culture picks and egg while keeping the oddities browsable", () => {
  const db = collection();
  const instagram = db
    .prepare(
      "SELECT * FROM finds WHERE status='published' AND platform='Instagram' ORDER BY featured DESC,created DESC,id",
    )
    .all();
  const oddities = instagram.filter((row) =>
    row.id.startsWith("collection-ig-odd-"),
  );
  const moments = instagram.filter((row) =>
    row.id.startsWith("collection-ig-pop-"),
  );
  assert.equal(oddities.length, 15);
  assert.equal(new Set(oddities.map((row) => row.creator)).size, 8);
  assert.equal(moments.length, 15);
  assert.equal(new Set(moments.map((row) => row.creator)).size, 15);
  assert.equal(instagram[0].id, "egg");
  assert.deepEqual(instagram.slice(1, 16), moments);
  assert.deepEqual(
    instagram.filter((row) => row.featured > 0),
    [instagram[0], ...moments],
  );
  assert(
    [...oddities, ...moments].every(
      (row) =>
        row.platform === "Instagram" &&
        row.demo_seconds === 0 &&
        row.evidence.includes("https://") &&
        parseSource(row.url).embed === row.url + "embed/",
    ),
  );
  db.close();
});

test("Twitter keeps its two founding finds and the previous ten selections", () => {
  const db = collection();
  const rows = db
    .prepare(
      "SELECT id,source FROM finds WHERE platform='Twitter' AND status='published'",
    )
    .all();
  assert.deepEqual(
    rows
      .filter((row) => !row.id.startsWith("collection-"))
      .map((row) => row.id)
      .sort(),
    ["candles", "everything"],
  );
  assert.deepEqual(
    rows
      .filter((row) => row.id.startsWith("collection-tw-new-"))
      .map((row) => row.source)
      .sort(),
    [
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
  db.close();
});

test("Every platform features its pop culture picks with source credit and zero initial votes", () => {
  const db = collection();
  for (const [platform, expected] of Object.entries({
    Twitter: 8,
    Instagram: 15,
    YouTube: 8,
    "Stack Exchange": 12,
  })) {
    const picks = db
      .prepare(
        "SELECT * FROM finds WHERE platform=? AND status='published' AND id LIKE 'collection-__-pop-%'",
      )
      .all(platform);
    assert.equal(picks.length, expected, platform);
    for (const row of picks) {
      assert.equal(row.collector, "museum");
      assert.equal(row.demo_seconds, 0);
      assert.equal(row.note, "");
      assert(row.featured > 0);
      assert(row.evidence && row.creator);
    }
  }
  assert.equal(
    db.prepare("SELECT status FROM finds WHERE source='yt:juEd6Yh8Sjg'").get()
      .status,
    "removed",
  );
  assert.equal(
    db.prepare("SELECT status FROM finds WHERE source='yt:KxlPGPupdd8'").get()
      .status,
    "published",
  );
  db.close();
});
