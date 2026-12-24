import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { presentationFor, type Find } from "../shared/archive";
import { SourcePost } from "./SourcePost";

// Login and block pages also fire load. Wait for a provider message before
// exposing the frame, and show the original text only on failure.
export function InlinePost({
  item,
  children,
}: {
  item: Find;
  children: ReactNode;
}) {
  const view = presentationFor(item);
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [reserved, reserve] = useState<number>();
  useEffect(() => {
    const node = box.current!;
    if (!window.IntersectionObserver || view.kind === "excerpt") {
      setNear(true);
      return;
    }
    // Leave room for short reversals and keep already-rendered text fallbacks.
    // Free distant player processes, timers and message listeners together.
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          window.clearTimeout(timer);
          setNear(true);
        } else if (view.kind === "frame") {
          timer = window.setTimeout(() => {
            const frame = node.querySelector("iframe");
            if (!frame || node.contains(document.fullscreenElement)) return;
            // Both the player and its placeholder have their own bottom margin.
            reserve(frame.getBoundingClientRect().height);
            setNear(false);
          }, 1000);
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [view.kind, item.url]);
  if (view.kind === "excerpt") return <div ref={box}>{children}</div>;
  const loading = (
    <div
      className="postLoading"
      style={
        reserved ? { height: reserved, minHeight: 0, width: "100%" } : undefined
      }
      data-platform={item.platform}
      role="status"
      aria-label={"Loading " + item.platform + " post"}
    >
      <span />
      <span />
      <span />
    </div>
  );
  const fallback = (
    <SourcePost key={item.url} item={item} view={view} loading={loading}>
      {children}
    </SourcePost>
  );
  return (
    <div className="inlinePost" ref={box}>
      {!near ? (
        loading
      ) : view.kind === "frame" ? (
        <Frame key={view.url} item={item} url={view.url} loading={loading}>
          {item.platform === "Reddit" || item.platform === "TikTok"
            ? fallback
            : children}
        </Frame>
      ) : (
        fallback
      )}
    </div>
  );
}
function Frame({
  item,
  url,
  loading,
  children,
}: {
  item: Find;
  url: string;
  loading: ReactNode;
  children: ReactNode;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number>();
  const [failed, setFailed] = useState(false);
  const youtube = item.platform === "YouTube";
  const loadedTimer = useRef<number | undefined>(undefined);
  const src = youtube
    ? url +
      "?enablejsapi=1&hl=en&origin=" +
      encodeURIComponent(window.location.origin)
    : url;
  useLayoutEffect(() => {
    if (failed) return;
    const origin = new URL(src).origin;
    const timer = window.setTimeout(() => setFailed(true), 10000);
    const ping = youtube
      ? window.setInterval(() => {
          iframe.current?.contentWindow?.postMessage(
            JSON.stringify({ event: "listening", id: 1 }),
            origin,
          );
        }, 350)
      : undefined;
    function stop() {
      window.clearTimeout(timer);
      window.clearTimeout(loadedTimer.current);
      window.clearInterval(ping);
    }
    function message(e: MessageEvent) {
      if (e.origin !== origin || e.source !== iframe.current?.contentWindow)
        return;
      let data = e.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== "object") return;
      let size: number | undefined;
      switch (item.platform) {
        case "Twitter": {
          const msg = data["twttr.embed"];
          if (msg?.method === "twttr.private.noResults") setFailed(true);
          if (msg?.method === "twttr.private.resize")
            size = Number(msg.params?.[0]?.height);
          break;
        }
        case "Instagram":
          if (data.type === "ERROR") setFailed(true);
          if (data.type === "MEASURE") size = Number(data.details?.height);
          break;
        case "Reddit":
          if (data.type === "error.embed") setFailed(true);
          if (data.type === "resize.embed") size = Number(data.data);
          break;
        case "YouTube":
          if (data.event === "onReady") {
            size = 0;
            iframe.current?.contentWindow?.postMessage(
              JSON.stringify({
                event: "command",
                func: "addEventListener",
                args: ["onError"],
                id: 1,
              }),
              origin,
            );
          }
          if (data.event === "onError" || data.info?.errorCode) setFailed(true);
          break;
        case "TikTok":
          if (data.type === "onPlayerReady") size = 560;
          if (data.type === "onError") setFailed(true);
          break;
      }
      if (
        size === undefined ||
        !Number.isFinite(size) ||
        size > 2400 ||
        (!youtube && size < 90)
      )
        return;
      stop();
      setHeight(size);
    }
    window.addEventListener("message", message);
    return () => {
      stop();
      window.removeEventListener("message", message);
    };
  }, [failed, src, item.platform, youtube]);
  if (failed) return children;
  const shown = height !== undefined;
  return (
    <div aria-busy={!shown}>
      {!shown && loading}
      <iframe
        ref={iframe}
        title={item.platform + " post by " + item.creator}
        className={(youtube ? "video " : "") + (shown ? "ready" : "waiting")}
        aria-hidden={!shown}
        tabIndex={shown ? 0 : -1}
        src={src}
        onError={() => setFailed(true)}
        onLoad={() => {
          // Blocked Reddit frames can complete without sending resize.embed.
          if (!shown && item.platform === "Reddit") {
            window.clearTimeout(loadedTimer.current);
            loadedTimer.current = window.setTimeout(
              () => setFailed(true),
              3000,
            );
          }
        }}
        style={height ? { height } : undefined}
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
        allowFullScreen
      />
    </div>
  );
}

// Keep visual reading order across the row as providers resize asynchronously.
export function Picks({ children }: { children: ReactNode }) {
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pending = new Set<HTMLElement>();
    let frame = 0;
    function arrange() {
      frame = 0;
      const sizes = Array.from(pending, (card) => ({
        card,
        span: "span " + Math.ceil((card.offsetHeight + 24) / 8),
      }));
      pending.clear();
      for (const { card, span } of sizes) {
        if (card.style.gridRowEnd !== span) card.style.gridRowEnd = span;
      }
    }
    const resize = new ResizeObserver((entries) => {
      for (const entry of entries) pending.add(entry.target as HTMLElement);
      if (!frame) frame = requestAnimationFrame(arrange);
    });
    for (const card of grid.current!.children) {
      pending.add(card as HTMLElement);
      resize.observe(card);
    }
    arrange();
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [children]);
  return (
    <div className="grid inlinePicks" ref={grid}>
      {children}
    </div>
  );
}
