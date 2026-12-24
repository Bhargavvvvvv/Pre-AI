import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { decodeHTML } from "entities";
import { readJson } from "../shared/body";
import { Platform } from "./Art";
import { dateLabel } from "./api";
import type { Find, Presentation } from "../shared/archive";

type Preview = {
  title?: string;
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
async function getPreview(url: string, signal: AbortSignal): Promise<Preview> {
  const cache = recent.get(url);
  if (cache && cache.until > Date.now()) return cache.data;
  if (backoffUntil > Date.now()) throw Error();
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error();

  const result = await readJson<{
    items: StackItem[];
    backoff?: number;
  }>(response);
  if (result.backoff) backoffUntil = Date.now() + result.backoff * 1000;
  const post = result.items[0];
  const license = /^CC BY-SA (2\.5|3\.0|4\.0)$/.exec(post.content_license)?.[1];
  const body = plain(post.body);
  if (!body || !license) throw Error();
  const profile = post.owner?.link && new URL(post.owner.link);
  const data: Preview = {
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
  const requestUrl = stack ? view.url : undefined;
  useEffect(() => {
    if (!requestUrl) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    getPreview(requestUrl, controller.signal)
      .then(setData, () => setData(null))
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestUrl]);
  if (failed || data === null) return children;
  if (requestUrl && !data) return loading;
  if (view.kind === "poster")
    return (
      <div className="photoPost">
        <a href={item.url} {...external}>
          <img
            src={view.url}
            alt={item.title || item.creator}
            referrerPolicy="no-referrer"
            onError={() => fail(true)}
          />
        </a>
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
  const author = data?.author || item.creator;
  const body = data?.body || item.title;
  if (!body) return children;
  return (
    <div className="sourcePost">
      <div className="sourceTop">
        <a href={item.url} {...external}>
          <Platform name={item.platform} />
        </a>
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
      {data?.title && stack && (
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
