import {
  columns,
  tables,
  publicFeed,
  personalize,
  refreshFeeds,
} from "../../server/feed.ts";
import { screen } from "../../server/screening.ts";
import { linkMetadata } from "../../server/metadata.ts";
import { privateHeaders } from "../../server/headers.ts";
import { BodyTooLarge, readJson, formLimit } from "../../shared/body.ts";
import {
  boards,
  checkDate,
  publicSeconds,
  parseSource,
  sourceKey,
  secondsNeeded,
  themes,
  type Find,
} from "../../shared/archive.ts";
import {
  authenticate,
  AuthError,
  digest,
  getMember,
  type AuthEnv,
} from "../../server/auth.ts";
type Env = AuthEnv & { ADMIN_KEY: string };
class Problem extends Error {
  status: number;
  existing?: string;
  constructor(message: string, status = 400, existing?: string) {
    super(message);
    this.status = status;
    this.existing = existing;
  }
}
function required(ok: unknown, msg: string, status = 400): asserts ok {
  if (!ok) throw new Problem(msg, status);
}
function checked<T>(fn: () => T) {
  try {
    return fn();
  } catch (e) {
    throw new Problem((e as Error).message);
  }
}
const fields =
  columns +
  ", EXISTS(SELECT 1 FROM seconds WHERE find=f.id AND collector=?) AS voted";
export const onRequest: PagesFunction<Env> = async ({
  request: req,
  env,
  waitUntil,
}) => {
  const url = new URL(req.url),
    route = url.pathname.slice(5),
    p = url.searchParams;
  const db = env.DB,
    query = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args);
  const headers = privateHeaders();
  const send = (data: unknown, status = 200) =>
    Response.json(data, { status, headers });
  try {
    const admin = route === "review";
    const me = await getMember(req, env);
    if (admin) required(me?.curator === true, "Page not found.", 404);
    const user = me?.id || "";
    if (req.method === "GET") {
      if (route === "session") return send({ me });
      if (route === "finds" || admin) {
        if (!admin) {
          const feed = await publicFeed(db, url, waitUntil);
          if (feed) {
            headers.set("X-Feed-Cache", feed.status);
            return send({ ...(await personalize(db, feed.value, user)), me });
          }
        }
        let conditions = ["f.status='published'"],
          order = "f.created DESC,f.featured DESC,f.id",
          args: string[] = [];
        const view = p.get("view"),
          board = p.get("board"),
          q = p.get("q")?.trim().slice(0, 1000),
          collector = p.get("collector"),
          id = p.get("id");
        let extra = "";
        if (admin) {
          extra =
            ", f.screening,f.check_started,f.check_note,f.embed_check,f.checked_at,f.evidence,(SELECT group_concat(detail,char(10)) FROM reports WHERE find=f.id) as reports";
          conditions = [
            view === "reports"
              ? "f.status='published' AND EXISTS(SELECT 1 FROM reports WHERE find=f.id)"
              : view === "eligible"
                ? "f.status='published' AND award IS NULL AND seconds>=" +
                  secondsNeeded
                : "f.status='pending'",
          ];
          if (view === "verify") conditions.push("f.screening='verify'");
          order = "f.created ASC,f.id";
        } else if (view === "mine") {
          if (!me) return send({ items: [], me });
          conditions = [
            "f.collector=?",
            `f.platform IN (${boards.map(() => "?").join(",")})`,
          ];
          args.push(user, ...boards);
          extra = ",f.reason,f.screening,f.check_started";
        } else if (view === "seconded") {
          if (!me) return send({ items: [], me });
          conditions.push(
            "f.id IN (SELECT find FROM seconds WHERE collector=?)",
          );
          args.push(user);
        } else if (view === "hall") conditions.push("f.award IS NOT NULL");
        else if (view === "picks") {
          conditions.push("f.featured>0");
          order = "f.featured DESC,f.id";
        }
        if (board) {
          if (!boards.some((b) => b === board))
            return send({ items: [], me, more: false });
          conditions.push("f.platform=?");
          args.push(board);
        }
        if (id) {
          conditions.push("f.id=?");
          args.push(id);
        }
        if (collector) {
          conditions.push("f.collector=?");
          args.push(collector);
        }
        if (q) {
          const key = sourceKey(q);
          if (key) {
            conditions.push("f.source=?");
            args.push(key);
          } else {
            conditions.push(
              "instr(lower(f.title||' '||f.creator||' '||c.name||' '||f.platform||' '||f.published||' '||coalesce(f.award,'')),lower(?))",
            );
            args.push(q);
          }
        }
        if (!admin && p.get("sort") === "featured")
          order = "f.featured DESC,f.created DESC,f.id";
        if (p.get("sort") === "top")
          order = "f.seconds DESC,f.created DESC,f.id";
        if (p.get("sort") === "old") order = "f.published ASC,f.id";
        const offset = Math.min(
          100000,
          Math.max(0, Number(p.get("offset")) | 0),
        );
        const { results } = await query(
          "SELECT " +
            fields +
            extra +
            tables +
            "WHERE " +
            conditions.join(" AND ") +
            " ORDER BY " +
            order +
            " LIMIT 13 OFFSET ?",
          user,
          ...args,
          offset,
        ).all<Find>();
        // Recover interrupted checks and older nominations when their owner
        // or a curator opens the queue. Claim each attempt atomically.
        if (admin || view === "mine") {
          const stale = results
            .slice(0, 12)
            .filter(
              (row) =>
                row.screening === "checking" &&
                (row.check_started || 0) < Date.now() - 30000,
            );
          if (stale.length)
            waitUntil(
              Promise.all(
                stale.map(async (row) => {
                  const started = Date.now();
                  const claim = await query(
                    "UPDATE finds SET check_started=? WHERE id=? AND status='pending' AND screening='checking' AND COALESCE(check_started,0)<?",
                    started,
                    row.id,
                    started - 30000,
                  ).run();
                  if (claim.meta.changes)
                    await screen(db, row.id, row.url, started);
                }),
              ),
            );
        }
        return send({
          items: results
            .slice(0, 12)
            .map((item) =>
              admin ? item : { ...item, seconds: publicSeconds(item.seconds) },
            ),
          more: results.length > 12,
          me,
        });
      }
      throw new Problem("Page not found.", 404);
    }
    required(req.method === "POST", "Method not allowed.", 405);
    required(
      req.headers.get("Origin") === url.origin &&
        req.headers.get("Content-Type") === "application/json",
      "Use the museum website to make changes.",
      403,
    );
    const body = await readJson<Record<string, unknown>>(req, formLimit).catch(
      (error) => {
        if (error instanceof BodyTooLarge) throw error;
        return null;
      },
    );
    required(
      body && typeof body === "object" && !Array.isArray(body),
      "Invalid form.",
    );
    const field = (k: string, max = 80, min = 1) => {
      const s = typeof body[k] === "string" ? body[k].trim() : "";
      required(
        s.length >= min &&
          s.length <= max &&
          !/[\x00-\x08\x0b-\x1f\x7f]/.test(s),
        "Check " + k + " (" + min + "–" + max + " characters).",
      );
      return s;
    };
    if (!admin) {
      const auth = ["auth/start", "auth/google", "auth/logout"].includes(route);
      required(
        auth || ["vote", "report", "submit", "profile"].includes(route),
        "Page not found.",
        404,
      );
      required(auth || me, "Sign in with Google to continue.", 401);
      if (route === "auth/logout")
        return send(await authenticate(route, req, env, body, headers));
      required(
        env.ADMIN_KEY?.trim(),
        "Account actions are temporarily unavailable.",
        503,
      );
      const window = Math.floor(Date.now() / 3600000);
      const bucket = await digest(
        env.ADMIN_KEY +
          ":" +
          window +
          ":" +
          (auth
            ? "network:" + req.headers.get("CF-Connecting-IP")
            : "collector:" + me!.id) +
          ":" +
          route,
      );
      const limit = auth
        ? 80
        : route === "vote"
          ? 120
          : route === "submit"
            ? 12
            : 25;
      const allowed = await query(
        "INSERT INTO limits VALUES(?,?,1) ON CONFLICT(window,bucket) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits",
        bucket,
        window,
        limit,
      ).first();
      required(allowed, "Too many requests. Please try again in an hour.", 429);
      if (Math.random() < 0.03)
        await query("DELETE FROM limits WHERE window<?", window - 1).run();
      if (auth) return send(await authenticate(route, req, env, body, headers));
    }
    if (route === "profile") {
      const name = field("name", 24, 3);
      required(
        /^[a-zA-Z0-9_]+$/.test(name) &&
          !/(museum|admin|moderator|curator|muhb)/i.test(name),
        "Use 3–24 letters, numbers or underscores. Museum staff names are reserved.",
      );
      const saved = await query(
        "UPDATE OR IGNORE collectors SET name=? WHERE id=? RETURNING id,name",
        name,
        me!.id,
      ).first();
      required(saved, "That name is taken. Try another.", 409);
      return send({ me: { ...me, ...saved } });
    }
    if (route === "submit") {
      const source = checked(() => parseSource(field("url", 1000)));
      if (source.timestamp) checked(() => checkDate(source.timestamp!));
      const hints = linkMetadata(source);
      const id = crypto.randomUUID();
      const started = Date.now();
      const added = await query(
        "INSERT OR IGNORE INTO finds(id,source,url,platform,creator,title,note,collector,published,screening,check_started) VALUES(?,?,?,?,?,?,?,?,?,'checking',?) RETURNING id",
        id,
        source.key,
        source.url,
        source.platform,
        hints.creator || "",
        "",
        "",
        me!.id,
        hints.published || null,
        started,
      ).first();
      if (!added) {
        const prev = await query(
          "SELECT id FROM finds WHERE source=? AND status='published'",
          source.key,
        ).first<Find>();
        throw new Problem(
          prev
            ? "Someone already nominated this original. You can second it instead."
            : "This original can’t be nominated again.",
          409,
          prev?.id,
        );
      }
      // Save first. Slow or blocked providers must never cost a nomination.
      waitUntil(screen(db, id, source.url, started));
      return send({ id, me }, 201);
    }
    const id = field("id");
    if (route === "vote") {
      required(
        typeof body.on === "boolean",
        "Choose whether to second this find.",
      );
      const on = body.on === true;
      const [, result] = await db.batch([
        on
          ? query(
              "INSERT OR IGNORE INTO seconds SELECT id,? FROM finds WHERE id=? AND status='published' AND collector!=?",
              me!.id,
              id,
              me!.id,
            )
          : query(
              "DELETE FROM seconds WHERE find=? AND collector=?",
              id,
              me!.id,
            ),
        query(
          "SELECT seconds,collector,EXISTS(SELECT 1 FROM seconds WHERE find=? AND collector=?) AS voted FROM finds WHERE id=? AND status='published'",
          id,
          me!.id,
          id,
        ),
      ]);
      const find = result.results[0] as Find;
      required(find, "This find is no longer available.", 404);
      required(
        find.collector !== me!.id,
        "You can’t second your own nomination.",
      );
      return send({ ...find, seconds: publicSeconds(find.seconds), me });
    }
    if (route === "report") {
      const r = await query(
        "INSERT INTO reports SELECT id,?,? FROM finds WHERE id=? AND status='published' ON CONFLICT(find,collector) DO UPDATE SET detail=excluded.detail RETURNING find",
        me!.id,
        field("detail", 600),
        id,
      ).first();
      required(r, "This find is no longer on display.", 404);
      return send({ ok: true });
    }
    if (admin) {
      const action = field("action"),
        find = await query("SELECT * FROM finds WHERE id=?", id).first<Find>();
      required(find, "Find not found.", 404);
      required(
        (find.status !== "pending" && body.check_started === undefined) ||
          body.check_started === find.check_started,
        "This nomination has newer checks. Refresh the queue.",
        409,
      );
      let result;
      if (action === "recheck") {
        const started = Date.now();
        const claim = await query(
          "UPDATE finds SET screening='checking',check_started=?,checked_at=NULL,check_note=NULL,embed_check=NULL,evidence=NULL WHERE id=? AND status='pending' AND screening IN ('verify','ready') AND screening=? AND check_started IS ?",
          started,
          id,
          find.screening,
          find.check_started,
        ).run();
        required(
          claim.meta.changes,
          "This check is already running or the post was reviewed.",
          409,
        );
        waitUntil(screen(db, id, find.url, started));
        return send({ ok: true });
      }
      if (action === "verify") {
        result = await query(
          "UPDATE finds SET screening='verify',check_note='Flagged for manual verification.',evidence=NULL WHERE id=? AND status='pending' AND screening='ready' AND check_started IS ?",
          id,
          find.check_started,
        ).run();
      } else if (
        (action === "approve" && find.status === "pending") ||
        (action === "correct" && find.status === "published")
      ) {
        const src = checked(() => parseSource(find.url));
        const correction = action === "correct";
        const ready = !correction && find.screening === "ready";
        required(
          correction || ready || find.screening === "verify",
          "Wait for automatic checks to finish.",
          409,
        );
        if (!correction && !ready) {
          required(
            typeof body.creator === "string" && body.creator.trim(),
            "Add the creator from the original post.",
          );
          required(
            src.timestamp ||
              (typeof body.published === "string" && body.published.trim()),
            "Add the original publication date.",
          );
        }
        const creator =
          ready && body.creator === undefined
            ? find.creator
            : field("creator", 80);
        required(creator.trim(), "Verify the creator before publishing.");
        const date = checked(() =>
          checkDate(
            src.timestamp ||
              (ready && body.published === undefined
                ? find.published || ""
                : field("published", 24)),
          ),
        );
        const unchanged =
          ready && date === find.published && creator === find.creator;
        const manualConfirmation =
          find.screening === "verify" && !correction && body.confirmed === true;
        const evidence =
          unchanged && find.evidence && !body.evidence
            ? find.evidence
            : manualConfirmation && !body.evidence
              ? "Creator and publication date confirmed by curator against " +
                src.key +
                "."
              : field("evidence", 300, 5);
        const title =
          body.original === undefined ? find.title : field("original", 400, 0);
        const update = query(
          "UPDATE finds SET status='published',published=?,evidence=?,featured=?,protected_music=?,title=?,creator=? WHERE id=? AND status=?" +
            (correction
              ? " AND EXISTS(SELECT 1 FROM reports WHERE find=finds.id)"
              : " AND screening=? AND check_started IS ?"),
          date,
          evidence,
          body.featured ? find.featured || 1 : 0,
          find.protected_music || (body.protected_music ? 1 : 0),
          title,
          creator,
          id,
          find.status,
          ...(correction ? [] : [find.screening, find.check_started]),
        );
        if (correction) {
          [result] = await db.batch([
            update,
            query("DELETE FROM reports WHERE find=? AND changes() > 0", id),
          ]);
        } else {
          result = await update.run();
        }
      } else if (action === "award" && find.status === "published") {
        const trophy = field("trophy");
        required(
          themes.some((t) => t === trophy),
          "Choose a trophy.",
        );
        result = await query(
          "UPDATE OR IGNORE finds SET award=?,trophy=? WHERE id=? AND status='published' AND award IS NULL AND seconds>=?",
          field("award", 80, 3),
          trophy,
          id,
          secondsNeeded,
        ).run();
      } else if (action === "reject" || action === "remove") {
        const reject = action === "reject";
        result = await query(
          "UPDATE finds SET status=?,reason=? WHERE id=? AND status=?" +
            (reject ? " AND screening IS ? AND check_started IS ?" : ""),
          reject ? "rejected" : "removed",
          reject && !String(body.reason || "").trim()
            ? "A curator declined this nomination."
            : field("reason", 300, 3),
          id,
          reject ? "pending" : "published",
          ...(reject ? [find.screening, find.check_started] : []),
        ).run();
      } else if (action === "dismiss")
        result = await query("DELETE FROM reports WHERE find=?", id).run();
      required(
        result?.meta.changes,
        "Check eligibility, award uniqueness and current review status.",
        409,
      );
      if (["approve", "correct", "remove", "award"].includes(action))
        await refreshFeeds(url.origin);
      return send({ ok: true });
    }
    throw new Problem("Page not found.", 404);
  } catch (e) {
    if (e instanceof BodyTooLarge)
      return send({ error: "This submission is too long." }, 413);
    if (e instanceof AuthError) return send({ error: e.message }, e.status);
    if (e instanceof Problem)
      return send({ error: e.message, existing: e.existing }, e.status);
    console.error("Archive operation failed", (e as Error).name);
    return send(
      { error: "The live archive is unavailable. Try again later." },
      503,
    );
  }
};
