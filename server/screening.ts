import {
  checkDate,
  cutoff,
  parseSource,
  type Source,
} from "../shared/archive.ts";
import { linkMetadata, lookupMetadata, type Metadata } from "./metadata.ts";

export function assess(source: Source, meta: Metadata) {
  const hints = linkMetadata(source);
  const creator = meta.creator || hints.creator;
  const confirmed = source.timestamp || meta.published;
  const published = confirmed || hints.published;
  // A day-only result on launch day, a second-precision time in the
  // launch second and an estimated ID date cannot establish eligibility.
  const ambiguous =
    published === cutoff.slice(0, 10) ||
    (!source.timestamp && published === cutoff.slice(0, 19) + ".000Z");
  const tooLate =
    !!confirmed &&
    !ambiguous &&
    confirmed >= cutoff &&
    Number.isFinite(Date.parse(confirmed));
  const issues: string[] = [];
  if (!meta.accessible)
    issues.push(meta.issue || "Public access is unconfirmed.");
  if (!meta.creator)
    issues.push(
      creator ? "Confirm the handle from the link." : "Creator missing.",
    );
  if (!confirmed)
    issues.push(
      published ? "The date is an estimate." : "Publication date missing.",
    );
  else if (ambiguous) issues.push("Check the exact launch-day time.");
  else if (!tooLate) {
    try {
      checkDate(confirmed);
    } catch {
      issues.push("Check the publication date.");
    }
  }
  if (!meta.embed && meta.accessible)
    issues.push("The provider did not confirm an embed.");
  if (!meta.title && !meta.embed) issues.push("No excerpt available.");
  const reason = tooLate
    ? "Published at or after the ChatGPT announcement on November 30, 2022."
    : null;
  const screening = tooLate ? "ineligible" : issues.length ? "verify" : "ready";
  const evidence =
    screening === "ready"
      ? `${source.platform} public metadata and ${source.timestamp ? "post ID" : "publication date"} verified for ${source.key}.`
      : null;
  return {
    creator,
    published: ambiguous ? null : published,
    title: meta.title,
    screening,
    reason,
    note: reason || issues.join(" ") || "Creator, source and cutoff checked.",
    embed: meta.embed
      ? source.platform === "Stack Exchange"
        ? "Post available"
        : "Embed offered"
      : source.embed
        ? "Embed unconfirmed"
        : "No native embed",
    evidence,
  };
}

// A worker can only finish its own pending attempt. Neither a late response
// nor a retry can overwrite a moderator decision.
export async function screen(
  db: D1Database,
  id: string,
  url: string,
  started: number,
) {
  try {
    const source = parseSource(url);
    const result = assess(source, await lookupMetadata(source));
    await db
      .prepare(
        `UPDATE finds SET
      creator=COALESCE(?,creator),published=?,title=COALESCE(?,title),
      status=?,reason=?,screening=?,check_note=?,embed_check=?,evidence=?,checked_at=unixepoch()
      WHERE id=? AND status='pending' AND screening='checking' AND check_started=?`,
      )
      .bind(
        result.creator || null,
        result.published || null,
        result.title || null,
        result.reason ? "rejected" : "pending",
        result.reason,
        result.screening,
        result.note,
        result.embed,
        result.evidence,
        id,
        started,
      )
      .run();
  } catch {
    await db
      .prepare(
        `UPDATE finds SET screening='verify',checked_at=unixepoch(),check_note='Automatic checks failed. Check the original or retry.'
      WHERE id=? AND status='pending' AND screening='checking' AND check_started=?`,
      )
      .bind(id, started)
      .run();
  }
}
