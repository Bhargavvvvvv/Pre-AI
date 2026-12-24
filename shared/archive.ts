export const boards = [
  "Twitter",
  "Instagram",
  "Reddit",
  "YouTube",
  "TikTok",
  "Stack Exchange",
] as const;
export type Board = (typeof boards)[number];
export const cutoff = "2022-11-30T19:38:38.421Z";
export const announcement = "https://x.com/sama/status/1598038815599661056";
export const secondsNeeded = 5;
export const launchMode = true;
export const defaultFeedOrder = launchMode ? "featured" : "new";
export type LaunchSummary = {
  total: number;
  dailyId: string | null;
  day: number;
};

export function publicSeconds(value: number | null) {
  return value !== null && (!launchMode || value >= secondsNeeded)
    ? value
    : null;
}

export function utcDay(now = Date.now()) {
  return Math.floor(now / 86_400_000);
}
export const themes = [
  "Candle",
  "Potato",
  "Egg",
  "Brain",
  "Disk",
  "Star",
  "Cup",
] as const;
export interface Find {
  id: string;
  platform: Board;
  url: string;
  creator: string;
  title: string;
  collector: string;
  name: string;
  published: string | null;
  status: "pending" | "published" | "rejected" | "removed";
  seconds: number | null;
  source_license: "2.5" | "3.0" | "4.0" | null;
  voted: number;
  award: string | null;
  trophy: string | null;
  featured: number;
  protected_music: number;
  reason?: string;
  reports?: string;
  screening?: "checking" | "ready" | "verify" | "ineligible" | null;
  check_started?: number | null;
  checked_at?: number | null;
  check_note?: string | null;
  embed_check?: string | null;
  evidence?: string | null;
}
export interface Source {
  key: string;
  platform: Board;
  url: string;
  suggestedCreator?: string;
  timestamp?: string;
  embed?: string;
}
export function parseSource(value: string): Source {
  const invalid = new Error(
    "Paste a full public post or comment link from one of the six boards. Open share links first to get the original URL.",
  );
  let u: URL;
  try {
    u = new URL(value.trim());
  } catch {
    throw invalid;
  }
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port
  )
    throw invalid;
  const host = u.hostname.replace(/^(www|mobile|m|old|new)\./, ""),
    path = u.pathname.replace(/\/+$/, "");
  let m;
  if (
    ["x.com", "twitter.com"].includes(host) &&
    (m =
      /^\/(?:[A-Za-z0-9_]{1,15}|i\/web)\/status(?:es)?\/([1-9]\d{0,18})(?:\/(?:photo|video)\/\d+)?$/.exec(
        path,
      ))
  ) {
    const id = m[1];
    return {
      key: "x:" + id,
      suggestedCreator: path.startsWith("/i/")
        ? undefined
        : "@" + path.split("/")[1],
      platform: "Twitter",
      url: "https://x.com/i/status/" + id,
      timestamp:
        id.length >= 15
          ? new Date(Number(BigInt(id) >> 22n) + 1288834974657).toISOString()
          : undefined,
      embed: "https://platform.twitter.com/embed/Tweet.html?dnt=true&id=" + id,
    };
  }
  if (
    host === "instagram.com" &&
    (m = /^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{4,15})$/.exec(path))
  ) {
    const url = "https://www.instagram.com/p/" + m[1] + "/";
    return {
      key: "ig:" + m[1],
      suggestedCreator:
        path.split("/").length === 4 ? "@" + path.split("/")[1] : undefined,
      platform: "Instagram",
      url,
      embed: url + "embed/",
    };
  }
  if (
    host === "tiktok.com" &&
    (m = /^\/@[\w.]+\/(?:video|photo)\/([1-9]\d{17,18})$/.exec(path))
  ) {
    const instant = new Date(Number(BigInt(m[1]) >> 32n) * 1000).toISOString();
    // Video IDs have second precision. The launch second needs separate evidence.
    const timestamp =
      instant.slice(0, 19) === cutoff.slice(0, 19) ? undefined : instant;
    return {
      key: "tt:" + m[1],
      suggestedCreator: path.split("/")[1],
      platform: "TikTok",
      url: "https://www.tiktok.com" + path,
      timestamp,
      embed: "https://www.tiktok.com/player/v1/" + m[1] + "?autoplay=0",
    };
  }
  if (["youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) {
    const id =
      host === "youtu.be"
        ? path.slice(1)
        : path === "/watch"
          ? u.searchParams.get("v")
          : /^\/(?:shorts|embed|live)\/([\w-]+)$/.exec(path)?.[1];
    const comment = u.searchParams.get("lc");
    if (
      !id ||
      !/^[-\w]{11}$/.test(id) ||
      (comment && !/^[\w.-]{5,150}$/.test(comment))
    )
      throw invalid;
    return {
      key: "yt:" + (comment || id),
      platform: "YouTube",
      url:
        "https://www.youtube.com/watch?v=" +
        id +
        (comment ? "&lc=" + comment : ""),
      embed: comment
        ? undefined
        : "https://www.youtube-nocookie.com/embed/" + id,
    };
  }
  if (["reddit.com", "redd.it"].includes(host)) {
    const match =
      host === "redd.it"
        ? /^\/([a-z0-9]+)$/i.exec(path)
        : /^(?:\/r\/[a-z0-9_]+)?\/comments\/([a-z0-9]+)(?:\/[^/]+(?:\/([a-z0-9]+))?)?$/i.exec(
            path,
          );
    if (!match) throw invalid;
    const post = match[1].toLowerCase(),
      comment = match[2]?.toLowerCase();
    const sub = path.match(/^\/r\/[a-z0-9_]+/i)?.[0] || "";
    const clean =
      sub + "/comments/" + post + (comment ? "/_/" + comment : "") + "/";
    return {
      key: comment ? "rc:" + comment : "r:" + post,
      platform: "Reddit",
      url: "https://www.reddit.com" + clean,
      embed:
        "https://embed.reddit.com" +
        clean +
        "?ref_source=embed&ref=share&embed=true",
    };
  }
  if (
    /^(?:[a-z0-9-]+\.)*(?:stackexchange\.com|stackoverflow\.com|superuser\.com|serverfault\.com|askubuntu\.com|mathoverflow\.net|stackapps\.com)$/.test(
      host,
    ) &&
    (m =
      /^\/(a|q|questions|answers)\/([1-9]\d{0,10})(?:\/[^/]+(?:\/(\d+))?)?$/.exec(
        path,
      ))
  ) {
    const comment = /^#comment(\d+)_(\d+)$/.exec(u.hash);
    const answer = m[1].startsWith("a")
      ? m[2]
      : m[1] === "questions"
        ? m[3] || /^#(\d+)$/.exec(u.hash)?.[1]
        : undefined;
    const id = comment?.[2] || answer || m[2];
    return {
      key: host + ":" + (comment ? "c" + comment[1] : id),
      platform: "Stack Exchange",
      url:
        "https://" +
        host +
        (answer || (comment && comment[2] !== m[2]) ? "/a/" : "/q/") +
        id +
        (comment ? u.hash : ""),
    };
  }
  throw invalid;
}
export function sourceKey(query: string) {
  if (!/^https?:\/\//i.test(query)) return;
  try {
    return parseSource(query).key;
  } catch {
    return;
  }
}
export function checkDate(value: string) {
  const iso = /^\d{4}-\d\d-\d\d$/.test(value)
    ? value + "T00:00:00.000Z"
    : value;
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(iso) ||
    !Number.isFinite(Date.parse(iso)) ||
    new Date(iso).toISOString() !== iso ||
    iso < "1990"
  )
    throw Error("Enter a valid UTC publication date.");
  if (iso >= cutoff)
    throw Error(
      "Too recent. The original must predate Nov 30, 2022 at 19:38:38.421 UTC.",
    );
  if (value === cutoff.slice(0, 10))
    throw Error("A launch-day post needs an exact UTC time before approval.");
  return value;
}

export function stackEndpoint(source: Source) {
  const { hostname, hash, pathname } = new URL(source.url);
  const comment = hash.match(/^#comment(\d+)_/)?.[1];
  const [, type, id] = pathname.split("/");
  const resource = comment
    ? "comments"
    : type === "q"
      ? "questions"
      : "answers";
  return `https://api.stackexchange.com/2.3/${resource}/${comment || id}?site=${hostname}`;
}

export type Presentation =
  | { kind: "frame" | "stack" | "poster"; url: string }
  | { kind: "stills" | "thumbnail" | "comment" | "excerpt" };

export function presentationFor(
  item: Pick<Find, "url" | "protected_music">,
): Presentation {
  let source: Source;
  try {
    source = parseSource(item.url);
  } catch {
    return { kind: "excerpt" };
  }
  if (source.key === "tt:6876424179084709126") return { kind: "stills" };
  if (source.platform === "Stack Exchange") {
    return { kind: "stack", url: stackEndpoint(source) + "&filter=withbody" };
  }
  if (source.platform === "YouTube" && !source.embed)
    return { kind: "comment" };
  if (item.protected_music) {
    if (source.platform === "TikTok") return { kind: "thumbnail" };
    if (source.platform === "YouTube")
      return {
        kind: "poster",
        url: "https://i.ytimg.com/vi/" + source.key.slice(3) + "/hqdefault.jpg",
      };
    return { kind: "excerpt" };
  }
  return source.embed
    ? { kind: "frame", url: source.embed }
    : { kind: "excerpt" };
}
