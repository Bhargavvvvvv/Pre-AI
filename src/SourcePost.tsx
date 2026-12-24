import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ArrowUpRight } from "lucide-react";
import { decodeHTML } from "entities";
import { Platform } from "./Art";
import { dateLabel } from "./api";
import type { Find, Presentation } from "../shared/archive";

type Preview = {
  title?: string;
  image?: string;
  body?: string;
  license?: string;
  score?: number;
  author?: string;
  profile?: string;
};
type StackItem = {
  title?: string;
  body: string;
  content_license: string;
  score: number;
  owner?: { display_name: string; link?: string };
};
// Convert provider markup to plain text. React escapes the decoded result.
function plain(html: string) {
  return decodeHTML(
    html
      .replace(/<br\s*\/?>|<\/(p|li|pre|h\d)>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const recent = new Map<string, { until: number; data: Preview }>();
let backoffUntil = 0;
async function getPreview(
  url: string,
  stack: boolean,
  signal: AbortSignal,
): Promise<Preview> {
  const cache = recent.get(url);
  if (cache && cache.until > Date.now()) return cache.data;
  if (stack && backoffUntil > Date.now()) throw Error();
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error();
  let data: Preview;
  if (stack) {
    const result = await response.json<{
      items: StackItem[];
      backoff?: number;
    }>();
    if (result.backoff) backoffUntil = Date.now() + result.backoff * 1000;
    const post = result.items[0];
    const license = /^CC BY-SA (2\.5|3\.0|4\.0)$/.exec(
      post.content_license,
    )?.[1];
    const body = plain(post.body);
    if (!body || !license) throw Error();
    const profile = post.owner?.link && new URL(post.owner.link);
    data = {
      body,
      license,
      score: post.score,
      title: post.title && plain(post.title),
      author: post.owner?.display_name && plain(post.owner.display_name),
      profile:
        profile &&
        profile.protocol === "https:" &&
        profile.hostname === new URL(url).searchParams.get("site")
          ? profile.href
          : undefined,
    };
  } else {
    data = await response.json<Preview>();
    if (!data.title && !data.image) throw Error();
  }
  if (recent.size >= 60) recent.delete(recent.keys().next().value!);
  recent.set(url, { data, until: Date.now() + 300000 });
  return data;
}

const external = { target: "_blank", rel: "noopener noreferrer" };
export function SourcePost({
  item,
  view,
  loading,
  children,
}: {
  item: Find;
  view: Presentation;
  loading: ReactNode;
  children: ReactNode;
}) {
  const [data, setData] = useState<Preview | null>();
  const [failed, fail] = useState(false);
  const stack = view.kind === "stack";
  const requestUrl = stack
    ? view.url
    : view.kind === "thumbnail" || view.kind === "frame"
      ? "/api/preview?id=" + encodeURIComponent(item.id)
      : undefined;
  useEffect(() => {
    if (!requestUrl) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    getPreview(requestUrl, stack, controller.signal)
      .then(setData, () => setData(null))
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestUrl, stack]);
  if (failed || data === null) return children;
  if (requestUrl && !data) return loading;
  const image = view.kind === "poster" ? view.url : data?.image;
  if (view.kind === "stills" || image)
    return (
      <div className="photoPost">
        {image ? (
          <a href={item.url} {...external}>
            <img
              src={image}
              alt={item.title || item.creator}
              referrerPolicy="no-referrer"
              onError={() => fail(true)}
            />
          </a>
        ) : (
          <Stills onError={() => fail(true)} />
        )}
        <a className="photoCredit" href={item.url} {...external}>
          <span>
            <b>{item.creator}</b>
            {item.title && <span>{item.title}</span>}
          </span>
          <Platform name={item.platform} />
          <ArrowUpRight size={17} />
        </a>
      </div>
    );
  const url = new URL(item.url);
  const reddit = item.platform === "Reddit";
  const subreddit = reddit && url.pathname.match(/^\/(r\/\w+)\//)?.[1];
  const comment = reddit && /\/comments\/\w+\/[^/]+\/\w+/.test(url.pathname);
  const author = data?.author || item.creator;
  // Keep the original excerpt when the provider only returns its headline.
  const body =
    data?.body ||
    (reddit && !comment && data?.title && !item.title.startsWith(data.title)
      ? data.title
      : item.title);
  if (!body) return children;
  return (
    <div className="sourcePost">
      <div className="sourceTop">
        <a href={item.url} {...external}>
          <Platform name={item.platform} />
        </a>
        {subreddit && <b>{subreddit}</b>}
        {stack && (
          <span>
            {url.hash
              ? "Comment"
              : url.pathname.startsWith("/a/")
                ? "Answer"
                : "Question"}{" "}
            · {data?.score}
          </span>
        )}
        {view.kind === "comment" && <span>Comment</span>}
      </div>
      {data?.title && (comment || stack) && (
        <a className="sourceTitle" href={item.url} {...external}>
          {data.title}
        </a>
      )}
      <PostBody text={body} />
      <div className="sourceCredit">
        <a href={data?.profile || item.url} {...external}>
          {author}
        </a>
        <span>{dateLabel(item.published)}</span>
        {data?.license && (
          <a
            href={`https://creativecommons.org/licenses/by-sa/${data.license}/`}
            {...external}
            title="Reformatted as plain text"
          >
            CC BY-SA {data.license}
          </a>
        )}
      </div>
    </div>
  );
}

function PostBody({ text }: { text: string }) {
  const [expanded, toggle] = useState(false);
  const cutoff =
    text.length > 420 ? Math.max(300, text.lastIndexOf(" ", 400)) : 0;
  return (
    <>
      <p>{cutoff && !expanded ? text.slice(0, cutoff) + "…" : text}</p>
      {!!cutoff && (
        <button
          className="textlink"
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
    </>
  );
}

// TikTok Newsroom published a single contact sheet of this post, five columns
// by three rows. Keep the stills on the publisher's CDN, with no video player.
const sheet =
  "https://p16-va-tiktok.ibyteimg.com/obj/musically-maliva-obj/6b91b682c1e695ed8b21ac8d16fbba68";
function Stills({ onError }: { onError: () => void }) {
  const [index, show] = useState(0);
  const touch = useRef<number | undefined>(undefined);
  const move = (step: number) => show((i) => (i + step + 15) % 15);
  return (
    <div
      className="stills"
      role="group"
      aria-label="Morning vibe stills from TikTok Newsroom"
      onTouchStart={(e) => {
        touch.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        if (touch.current === undefined) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        if (Math.abs(dx) > 40) move(dx < 0 ? 1 : -1);
        touch.current = undefined;
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") move(-1);
        if (e.key === "ArrowRight") move(1);
      }}
    >
      <div className="stillCrop">
        <img
          src={sheet}
          alt="Doggface skateboarding with cranberry juice"
          draggable={false}
          referrerPolicy="no-referrer"
          onError={onError}
          style={{
            left: -(index % 5) * 101.4 + "%",
            top: -Math.floor(index / 5) * 114.8 + "%",
          }}
        />
      </div>
      <button aria-label="Previous still" onClick={() => move(-1)}>
        <ChevronLeft />
      </button>
      <span aria-live="polite">{index + 1} / 15</span>
      <button aria-label="Next still" onClick={() => move(1)}>
        <ChevronRight />
      </button>
    </div>
  );
}
