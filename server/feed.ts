import {
  boards,
  launchMode,
  publicSeconds,
  utcDay,
  type Find,
  type LaunchSummary,
} from "../shared/archive.ts";
import { cachedPublic, revision, invalidateFeeds } from "./edge.ts";

export const columns = `f.id, f.url, f.platform, f.creator, f.title, f.collector, f.published, f.status, f.featured, f.protected_music, f.seconds, f.source_license, f.award, f.trophy, c.name`;
export const tables = " FROM finds f JOIN collectors c ON c.id=f.collector ";
const selectPublic =
  "SELECT " + columns + tables + "WHERE f.status='published'";
const orders = {
  new: "f.created DESC,f.featured DESC,f.id",
  featured: "f.featured DESC,f.created DESC,f.id",
  top: "f.seconds DESC,f.created DESC,f.id",
  old: "f.published ASC,f.id",
};
type PublicFind = Omit<Find, "voted">;
type PublicPage = {
  items: PublicFind[];
  more: boolean;
  launch?: LaunchSummary;
};

// A brief burst of identical reads can reuse plain public data in one
// Worker instance. Never keep Request/Response objects or pending I/O here.
const recent = new Map<string, { until: number; page: PublicPage }>();
export async function refreshFeeds(origin: string) {
  recent.clear();
  await invalidateFeeds(origin);
}

// Only canonical platform feeds and the Hall can use this path. There is no
// request, session, or account identifier available to either cache producer.
export async function publicFeed(
  db: D1Database,
  url: URL,
  waitUntil: (task: Promise<unknown>) => void,
) {
  const p = url.searchParams;
  const board = boards.find((b) => b === p.get("board"));
  const hall = p.get("view") === "hall" && !p.has("board");
  if (
    !(hall || (board && !p.has("view"))) ||
    p.has("id") ||
    p.has("q") ||
    p.has("collector")
  )
    return;
  const requested = p.get("sort") || "new";
  const sort = Object.hasOwn(orders, requested)
    ? (requested as keyof typeof orders)
    : "new";
  const offset = Math.min(100000, Math.max(0, Number(p.get("offset")) | 0));
  const today = utcDay();
  const day = offset && Number(p.get("day")) === today - 1 ? today - 1 : today;
  const version = launchMode ? day : "normal";
  // Bound key cardinality for arbitrary offsets, without dropping deep pages.
  const cacheable = offset % 12 === 0 && offset < 240;
  const key = [url.origin, version, board || "hall", sort, offset].join("/");
  const hot = recent.get(key);
  if (hot && hot.until > Date.now()) return { value: hot.page, status: "HIT" };
  const epoch = await revision(url.origin);
  async function load(): Promise<PublicPage> {
    let launch: LaunchSummary | undefined;
    if (board && launchMode) {
      const summary = await cachedPublic(
        url.origin,
        ["pick", epoch, board, day],
        12,
        async () => {
          const row = await db
            .prepare(
              `SELECT total,
          (SELECT id FROM finds INDEXED BY daily_picks WHERE platform=? AND status='published' AND featured>0
           ORDER BY id LIMIT 1 OFFSET (? % MAX(1,(SELECT count(*) FROM finds INDEXED BY daily_picks
           WHERE platform=? AND status='published' AND featured>0)))) AS dailyId
          FROM archive_total WHERE singleton=1`,
            )
            .bind(board, day, board)
            .first<{ total: number; dailyId: string | null }>();
          if (!row) throw Error("Missing archive total");
          return { ...row, day };
        },
        waitUntil,
      );
      launch = summary.value;
    }

    // Fetch the pinned card separately so SQLite can stream the rest in
    // index order. On later pages discount the single pin from the offset.
    const pin = sort === "featured" && launch?.dailyId;
    const insertPin = !!pin && offset === 0;
    const statements = [];
    if (insertPin)
      statements.push(
        db
          .prepare(selectPublic + " AND f.id=? AND f.platform=?")
          .bind(pin, board),
      );
    const filter = hall ? " AND f.award IS NOT NULL" : " AND f.platform=?";
    const sql =
      selectPublic +
      filter +
      (pin ? " AND f.id<>?" : "") +
      " ORDER BY " +
      orders[sort] +
      " LIMIT ? OFFSET ?";
    statements.push(
      db
        .prepare(sql)
        .bind(
          ...(board ? [board] : []),
          ...(pin ? [pin] : []),
          insertPin ? 12 : 13,
          pin && offset ? offset - 1 : offset,
        ),
    );
    const rows = (await db.batch<PublicFind>(statements)).flatMap(
      (r) => r.results,
    );
    return {
      items: rows
        .slice(0, 12)
        .map((row) => ({ ...row, seconds: publicSeconds(row.seconds) })),
      more: rows.length > 12,
      launch,
    };
  }
  if (!cacheable) return { value: await load(), status: "BYPASS" };
  const result = await cachedPublic(
    url.origin,
    ["feed", epoch, version, board || "hall", sort, offset],
    45,
    load,
    waitUntil,
  );
  if (recent.size >= 32) recent.delete(recent.keys().next().value!);
  recent.set(key, { page: result.value, until: Date.now() + 2000 });
  return result;
}

// Live vote state never goes into shared storage. A signed-in reader still
// sees a recent vote immediately when navigating away and back.
export async function personalize(
  db: D1Database,
  page: PublicPage,
  user: string,
) {
  const votes = new Map<string, { seconds: number; voted: number }>();
  if (user && page.items.length) {
    const ids = page.items.map((row) => row.id);
    const { results } = await db
      .prepare(
        `SELECT id,seconds,
      EXISTS(SELECT 1 FROM seconds WHERE find=f.id AND collector=?) AS voted
      FROM finds f WHERE status='published' AND id IN (${ids.map(() => "?").join(",")})`,
      )
      .bind(user, ...ids)
      .all<{ id: string; seconds: number; voted: number }>();
    for (const row of results) votes.set(row.id, row);
  }
  return {
    ...page,
    items: page.items
      .filter((row) => !user || votes.has(row.id))
      .map((row) => {
        const vote = votes.get(row.id);
        return {
          ...row,
          voted: vote?.voted ?? 0,
          seconds: vote ? publicSeconds(vote.seconds) : row.seconds,
        };
      }),
  };
}
