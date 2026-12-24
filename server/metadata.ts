import { decodeHTML } from "entities";
import { parseSource, stackEndpoint, type Source } from "../shared/archive.ts";

export type Metadata = {
  creator?: string;
  published?: string;
  title?: string;
  accessible?: boolean;
  embed?: boolean;
  issue?: string;
};

function excerpt(raw: unknown) {
  if (typeof raw !== "string") return;
  const text = decodeHTML(
    raw.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]*>/g, ""),
  )
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    .trim();
  if (!text || /^\[(deleted|removed)\]$/i.test(text)) return;
  return text.length > 400
    ? text.slice(0, 398).replace(/[\uD800-\uDBFF]$/, "") + "…"
    : text;
}

// An Instagram shortcode may encode when the media ID was created. Only
// suggest a day for review, never use it to settle the launch-day cutoff.
function instagramDay(code: string) {
  if (!/^[\w-]{9,11}$/.test(code)) return;
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let id = 0n;
  for (const digit of code) id = id * 64n + BigInt(alphabet.indexOf(digit));
  const ms = Number(id >> 23n) + 1314220021721;
  if (ms > Date.now() || ms < Date.UTC(2012, 0, 1)) return;
  return new Date(ms).toISOString().slice(0, 10);
}

export function linkMetadata(source: Source): Metadata {
  return {
    creator: source.suggestedCreator,
    published:
      source.timestamp ??
      (source.platform === "Instagram"
        ? instagramDay(source.key.slice(3))
        : undefined),
  };
}

function creatorName(value: unknown) {
  if (typeof value !== "string") return;
  const name = decodeHTML(value).trim();
  if (name && name.length <= 80 && !/[\x00-\x1f\x7f]/.test(name)) return name;
}
function timestamp(value: unknown) {
  if (typeof value === "number") value = new Date(value * 1000).toISOString();
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/.test(
      value,
    )
  )
    return;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms < Date.UTC(1990, 0, 1) || ms > Date.now())
    return;
  return value.length === 10 ? value : new Date(ms).toISOString();
}

// Callers construct provider URLs from parseSource's validated components.
// Keep redirect targets, cookies and visitor credentials out of these requests.
export async function providerRequest(url: string, html = false) {
  const response = await fetch(url, {
    redirect: "manual",
    headers: {
      "User-Agent":
        "MuseumOfUnsupervisedHumanBrains/1.0 (public post previews)",
      Accept: html ? "text/html" : "application/json",
    },
    signal: AbortSignal.timeout(3500),
    cf: {
      cacheEverything: !html,
      cacheTtlByStatus: { "200-299": 900, "400-599": 60 },
    },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ProviderError(response.status);
  }
  return response;
}
class ProviderError extends Error {
  status: number;
  constructor(status: number) {
    super("Provider unavailable");
    this.status = status;
  }
}
function issueFor(error: unknown) {
  if (error instanceof ProviderError) {
    if ([404, 410].includes(error.status))
      return "The original could not be found.";
    if (error.status === 429) return "The provider is rate limiting lookups.";
    if ([401, 403].includes(error.status))
      return "The provider restricted access.";
  }
  return "Could not confirm public access.";
}

async function pageMetadata(source: Source): Promise<Metadata> {
  const instagram = source.platform === "Instagram";
  const reddit = source.platform === "Reddit";
  const response = await providerRequest(
    instagram ? source.embed! + "captioned/" : source.url,
    true,
  );
  const meta: Metadata = {};
  const page = new HTMLRewriter();
  let caption = "";
  let videoUrl: string | null = null;
  if (instagram) {
    page
      .on(".Caption", {
        text(chunk) {
          if (caption.length < 600) caption += chunk.text;
        },
      })
      .on("a.Username", {
        element(el) {
          const handle = el
            .getAttribute("href")
            ?.match(/^https:\/\/www\.instagram\.com\/([\w.]{1,30})\//)?.[1];
          if (handle) meta.creator = "@" + handle;
        },
      })
      .on("time[datetime]", {
        element(el) {
          meta.published ??= timestamp(el.getAttribute("datetime"));
        },
      });
  } else if (reddit) {
    const [kind, id] = source.key.split(":");
    const comment = kind === "rc";
    page.on(comment ? "shreddit-comment" : "shreddit-post", {
      element(el) {
        const fullname = el.getAttribute(comment ? "thingid" : "id");
        if (fullname !== (comment ? "t1_" : "t3_") + id) return;
        meta.accessible = true;
        if (!comment) meta.title = excerpt(el.getAttribute("post-title"));
        const name = el.getAttribute("author");
        if (name && /^[\w-]{1,30}$/.test(name)) meta.creator = "u/" + name;
        meta.published = timestamp(el.getAttribute("created"));
      },
    });
  } else {
    page
      .on('meta[property="og:url"]', {
        element(el) {
          videoUrl = el.getAttribute("content");
        },
      })
      .on('meta[property="og:title"]', {
        element(el) {
          meta.title ??= excerpt(el.getAttribute("content"));
        },
      })
      .on('[itemprop="author"] [itemprop="name"]', {
        element(el) {
          meta.creator ??= creatorName(el.getAttribute("content"));
        },
      })
      .on('meta[itemprop="datePublished"]', {
        element(el) {
          meta.published ??= timestamp(el.getAttribute("content"));
        },
      });
  }
  // Parse the HTML stream without retaining page content or loading media.
  await page
    .transform(response)
    .body?.pipeTo(new WritableStream({ write() {} }));
  if (instagram && meta.creator) {
    const handle = meta.creator.slice(1);
    meta.title = excerpt(
      caption.startsWith(handle) ? caption.slice(handle.length) : caption,
    );
    meta.accessible = true;
    meta.embed = true;
  }
  if (!reddit && !instagram) {
    if (videoUrl !== source.url) return {};
    meta.accessible = !!(meta.creator || meta.published);
  }
  return meta;
}

type OEmbed = {
  author_name?: string;
  author_url?: string;
  url?: string;
  title?: string;
  html?: string;
  embed_product_id?: string;
};
async function oEmbed(source: Source): Promise<Metadata> {
  const host =
    source.platform === "Twitter"
      ? "publish.x.com"
      : new URL(source.url).hostname;
  const response = await providerRequest(
    "https://" +
      host +
      "/oembed?url=" +
      encodeURIComponent(source.url) +
      (source.platform === "YouTube" ? "&format=json" : ""),
  );
  const value = await response.json<OEmbed>();
  if (typeof value.html !== "string" || !value.html.trim()) return {};
  const data: Metadata = { embed: true, accessible: true };
  if (source.platform === "Twitter") {
    if (!value.url || parseSource(value.url).key !== source.key) return {};
    const handle = value.author_url?.match(
      /^https:\/\/(?:twitter|x)\.com\/([A-Za-z0-9_]{1,15})\/?$/,
    )?.[1];
    if (handle) data.creator = "@" + handle;
    data.title = excerpt(value.html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1]);
  } else if (source.platform === "Reddit") {
    const name = creatorName(value.author_name);
    if (name && /^[\w-]{1,30}$/.test(name)) data.creator = "u/" + name;
    // The title of a comment embed belongs to its parent discussion.
    if (!source.key.startsWith("rc:")) data.title = excerpt(value.title);
    if (!data.creator) data.accessible = false;
  } else if (source.platform === "TikTok") {
    if (
      value.embed_product_id &&
      String(value.embed_product_id) !== source.key.slice(3)
    )
      return {};
    const handle = value.author_url?.match(
      /^https:\/\/(?:www\.)?tiktok\.com\/(@[\w.]+)\/?$/,
    )?.[1];
    if (handle) data.creator = handle;
    data.title = excerpt(value.title);
  } else {
    data.creator = creatorName(value.author_name);
    data.title = excerpt(value.title);
  }
  return data;
}

export async function lookupMetadata(source: Source): Promise<Metadata> {
  try {
    if (source.platform === "Stack Exchange") {
      const response = await providerRequest(
        stackEndpoint(source) + "&filter=withbody",
      );
      const data = await response.json<{
        items: Array<{
          owner?: { display_name?: string };
          creation_date: number;
          body?: string;
          title?: string;
        }>;
      }>();
      const item = data.items?.[0];
      if (!item) return { issue: "The original could not be found." };
      return {
        creator: creatorName(item.owner?.display_name),
        published: timestamp(item.creation_date),
        title: excerpt(item.title || item.body),
        accessible: true,
        embed: !!item.body,
      };
    }
    if (source.platform === "Instagram") return await pageMetadata(source);
    if (source.platform === "YouTube" && !source.embed)
      return {
        issue:
          "The video page does not identify this commenter or the comment date.",
      };
    if (source.platform === "Reddit" || source.platform === "YouTube") {
      const [page, widget] = await Promise.allSettled([
        pageMetadata(source),
        oEmbed(source),
      ]);
      const meta: Metadata = page.status === "fulfilled" ? page.value : {};
      if (widget.status === "fulfilled") {
        const info = widget.value;
        meta.creator ??= info.creator;
        meta.title ??= info.title;
        meta.embed = info.embed;
        meta.accessible ||= info.accessible;
      } else if (!meta.accessible) meta.issue = issueFor(widget.reason);
      return meta;
    }
    return await oEmbed(source);
  } catch (e) {
    return { issue: issueFor(e) };
  }
}
