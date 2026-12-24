import {
  useLayoutEffect,
  useEffect,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Ellipsis,
  ArrowUp,
  ArrowUpRight,
  ArrowBigUp,
  ArrowDownWideNarrow,
  Search,
  UserRound,
  Plus,
  Menu,
  X,
  Shuffle,
  Link2,
  Flag,
  BadgeCheck,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { FaTwitter } from "react-icons/fa";
import {
  announcement,
  defaultFeedOrder,
  publicSeconds,
  launchMode,
  boards,
  secondsNeeded,
  type Find,
} from "../shared/archive";
import { Pixel, Platform, Trophy } from "./Art";
import {
  api,
  ApiError,
  list,
  dateLabel,
  type Listing,
  type Member,
} from "./api";
import { InlinePost, Picks } from "./InlinePost";
import { GoogleSignIn, type Intent } from "./GoogleSignIn";
import { Dialog, Original, Review, SearchForm, SendForm } from "./Forms";
import "@fontsource-variable/dm-sans/index.css";
import "@fontsource/jersey-10/latin-400.css";
import "@fontsource/caveat/latin-700.css";
import "@fontsource/space-mono/latin-400.css";
import "./style.css";

type Modal =
  | "signin"
  | "submit"
  | "search"
  | "report"
  | "profile"
  | "about"
  | "announcement"
  | "find";
const title = "Museum of Unsupervised Human Brains";
const platformPaths = boards.map((name) => {
  const slug = name.toLowerCase().replace(" ", "-");
  return { name, slug, path: "/?platform=" + slug + "#archive" };
});
// Preserve links shared before platform feeds moved to the homepage.
function currentLocation() {
  const url = new URL(window.location.href);
  const [, page, slug] = url.pathname.split("/");
  if (page === "boards") {
    url.pathname = "/";
    if (platformPaths.some((p) => p.slug === slug))
      url.searchParams.set("platform", slug);
    url.hash = "archive";
    history.replaceState(null, "", url);
  }
  if (
    url.pathname === "/" &&
    url.searchParams.has("platform") &&
    !platformPaths.some((p) => p.slug === url.searchParams.get("platform"))
  ) {
    url.searchParams.delete("platform");
    history.replaceState(null, "", url);
  }
  return url.href;
}

function BackToTop() {
  const [visible, show] = useState(false);
  useEffect(() => {
    const update = () => show(window.scrollY > window.innerHeight);
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return visible ? (
    <button
      className="btn pink backToTop"
      aria-label="Back to top"
      title="Back to top"
      onClick={() => {
        document
          .querySelector<HTMLElement>(".logo")
          ?.focus({ preventScroll: true });
        window.scrollTo({
          top: 0,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
        });
      }}
    >
      <ArrowUp size={22} strokeWidth={2.5} />
    </button>
  ) : null;
}
function Tweet({ open }: { open: () => void }) {
  return (
    <div className="tweetWrap">
      <button
        className="tweet"
        onClick={open}
        aria-label="View Sam Altman’s announcement"
      >
        <span className="tweetHeader">
          <img src="/sama.jpg" width="40" height="40" alt="" />
          <span>
            <b>
              Sam Altman <BadgeCheck fill="#199bea" stroke="white" size={18} />
            </b>
            <small>@sama</small>
          </span>
          <FaTwitter size={24} color="#1d9bf0" />
        </span>
        <span className="quote">
          today we launched ChatGPT. try talking with it here:{" "}
          <span>chat.openai.com</span>
        </span>
        <span className="time">
          7:38 PM · Nov 30, 2022 <span>UTC</span>
        </span>
      </button>
      <div className="annotation" aria-hidden="true">
        The cutoff
        <svg
          viewBox="0 0 96 53"
          width="84"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M79 3Q72 44 6 34M19 24L5 34L19 45" />
        </svg>
      </div>
    </div>
  );
}
function Hero({ open }: { open: () => void }) {
  return (
    <section className="hero">
      <h1>
        Museum of Unsupervised
        <br />
        <span>Human Brains</span>
      </h1>
      <p>
        A community archive of the funniest, weirdest and most brilliant
        <br className="wide" /> things humans posted before ChatGPT.
      </p>
      <Tweet open={open} />
    </section>
  );
}
function PostMetadata({ item }: { item: Find }) {
  return (
    <div className="row postMetadata">
      <Platform name={item.platform} />
      {item.source_license && (
        <a
          className="textlink"
          href={`https://creativecommons.org/licenses/by-sa/${item.source_license}/`}
          target="_blank"
          rel="noreferrer"
        >
          CC BY-SA {item.source_license}
        </a>
      )}
      <small>{dateLabel(item.published)}</small>
    </div>
  );
}
function App() {
  const [paging, setPaging] = useState(false);
  const [pageFailed, setPageFailed] = useState(false);
  const nextPage = useRef<HTMLButtonElement>(null);
  const pageRequest = useRef<AbortController | null>(null);
  const archive = useRef<HTMLElement>(null);
  const [location, locate] = useState(currentLocation),
    [menu, setMenu] = useState(""),
    [modal, show] = useState<Modal>(),
    [intent, setIntent] = useState<Intent>("account"),
    [selected, pick] = useState<Find>(),
    [data, set] = useState<Listing>({ items: [], me: null }),
    [loading, load] = useState(true),
    [error, fail] = useState(""),
    [epoch, refresh] = useState(0),
    [busy, voting] = useState(false),
    [toast, tell] = useState("");
  const url = new URL(location),
    [page = "", id = ""] = url.pathname.slice(1).split("/"),
    home = page === "",
    params = url.searchParams;
  const activePlatform =
    platformPaths.find(({ slug }) => slug === params.get("platform")) ??
    platformPaths[0];
  const view = params.get("view") || "pending",
    sort = params.get("sort") || (home ? defaultFeedOrder : "new"),
    q = params.get("q") || "";
  const { items, me, offline } = data;
  const isAdmin = page === "review",
    hall = page === "hall-of-fame",
    mine = page === "profile",
    seconded = mine && view === "seconded",
    detail = page === "find";
  const header = useRef<HTMLElement>(null);
  const sessionChannel = useRef<BroadcastChannel | null>(null);
  const sectionTitle = home
    ? "The Archive"
    : hall
      ? "Hall of Fame"
      : mine
        ? "My collection"
        : page === "collector"
          ? items[0]?.name || "Collector"
          : page === "search"
            ? "Search the archive"
            : isAdmin
              ? me?.curator
                ? "Curator desk"
                : loading
                  ? ""
                  : "Page not found"
              : detail
                ? "Find"
                : "The Archive";
  const canReview = isAdmin && me?.curator === true;
  function loadListing(params: URLSearchParams, signal?: AbortSignal) {
    return list(params, { review: isAdmin, signal });
  }
  function reload() {
    refresh((v) => v + 1);
  }
  function close() {
    show(undefined);
    setMenu("");
  }
  function go(path: string) {
    history.pushState(null, "", path);
    close();
    locate(window.location.href);
    if (!path.endsWith("#archive")) window.scrollTo(0, 0);
    if (window.location.href === location) reload();
  }
  function chooseFeed(slug: string, order: string) {
    if (slug === activePlatform.slug && order === sort) return;
    const search = new URLSearchParams({ platform: slug });
    if (order !== defaultFeedOrder) search.set("sort", order);
    // Keep the hero in place for a visitor near the top. Deep in a feed,
    // start the next platform at its first post, with the controls in view.
    if ((archive.current?.getBoundingClientRect().top ?? 0) < 0)
      archive.current?.scrollIntoView();
    history.pushState(null, "", "/?" + search);
    locate(window.location.href);
  }
  function popup(value: Modal) {
    setMenu("");
    show(value);
  }
  function signIn(next: Intent) {
    setIntent(next);
    popup("signin");
  }
  function signedIn(member: Member) {
    sessionChannel.current?.postMessage("changed");
    set((d) => ({ ...d, me: member }));
    if (intent === "vote" && selected) {
      close();
      void vote(selected).finally(reload);
    } else {
      if (intent === "submit" || intent === "report") popup(intent);
      else close();
      reload();
    }
  }
  async function signOut() {
    try {
      await api("auth/logout", {});
      sessionChannel.current?.postMessage("changed");
      window.google?.accounts.id.disableAutoSelect();
      pick(undefined);
      if (isAdmin) {
        history.replaceState(null, "", "/");
        locate(window.location.href);
      }
      done();
      tell("Signed out.");
    } catch (e) {
      tell((e as Error).message);
    }
  }
  function done() {
    close();
    reload();
  }
  useEffect(() => {
    // Discard any private content after a session change in another tab
    // or when restoring a page from the browser's back/forward cache.
    const reset = () => {
      pick(undefined);
      done();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    const channel =
      "BroadcastChannel" in window
        ? new BroadcastChannel("museum-session")
        : null;
    sessionChannel.current = channel;
    if (channel) channel.onmessage = reset;
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      sessionChannel.current = null;
      channel?.close();
    };
  }, []);
  useEffect(() => {
    const back = () => {
      close();
      locate(currentLocation());
    };
    const outside = (e: PointerEvent) => {
      if (!header.current?.contains(e.target as Node)) setMenu("");
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu("");
    };
    window.addEventListener("popstate", back);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("popstate", back);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => tell(""), 3400);
      return () => clearTimeout(t);
    }
  }, [toast]);
  function filters() {
    const p = new URLSearchParams();
    if (hall || mine || isAdmin)
      p.set("view", hall ? "hall" : mine ? "mine" : view);
    if (seconded) p.set("view", "seconded");
    if (home) p.set("board", activePlatform.name);
    if (page === "collector") p.set("collector", id);
    if (detail) p.set("id", id);
    if (page === "search" && q) p.set("q", q);
    if (sort !== "new") p.set("sort", sort);
    return p;
  }
  useEffect(() => {
    document.title =
      home || !sectionTitle
        ? title
        : (detail ? items[0]?.creator || "Find" : sectionTitle) + " · MUHB";
  }, [home, detail, sectionTitle, items]);
  useLayoutEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    set((previous) => ({
      items: [],
      me: null,
      launch: home ? previous.launch : undefined,
    }));
    setPaging(false);
    setPageFailed(false);
    if (home && url.hash === "#archive") archive.current?.scrollIntoView();
    fail("");
    load(true);
    loadListing(filters(), signal)
      .then((r) => {
        if (!signal.aborted) set(r);
      })
      .catch((e) => {
        if (!signal.aborted) {
          if (!(isAdmin && e.status === 404)) fail(e.message);
          set({ items: [], me: null });
        }
      })
      .finally(() => {
        if (!signal.aborted) load(false);
      });
    return () => {
      controller.abort();
      pageRequest.current?.abort();
      pageRequest.current = null;
    };
  }, [location, epoch]);
  // Refresh only in-flight nominations. Keep the rest of the queue mounted
  // so an automatic result never clears a curator's unsaved edits.
  useEffect(() => {
    if (!(canReview || (mine && !seconded))) return;
    const pending = items.filter(
      (i) => i.status === "pending" && i.screening === "checking",
    );
    if (!pending.length) return;
    const controller = new AbortController();
    let timer: number;
    async function poll() {
      try {
        const updates = await Promise.all(
          pending.map(async (item) => {
            const p = filters();
            p.set("id", item.id);
            const result = await loadListing(p, controller.signal);
            return [item.id, result.items[0]] as const;
          }),
        );
        if (controller.signal.aborted) return;
        const byId = new Map(updates);
        set((current) => ({
          ...current,
          items: current.items.flatMap((item) => {
            if (!byId.has(item.id)) return [item];
            const updated = byId.get(item.id);
            return updated ? [updated] : [];
          }),
        }));
      } catch {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 5000);
      }
    }
    timer = window.setTimeout(poll, 2200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [items, location]);
  async function more() {
    if (pageRequest.current || !data.more || loading) return;
    const request = new AbortController();
    pageRequest.current = request;
    setPaging(true);
    setPageFailed(false);
    const p = filters();
    p.set("offset", String(items.length));
    if (data.launch) p.set("day", String(data.launch.day));
    try {
      const r = await loadListing(p, request.signal);
      if (request.signal.aborted || window.location.href !== location) return;
      set((current) => {
        const seen = new Set(current.items.map((i) => i.id));
        const added = r.items.filter((i) => !seen.has(i.id));
        return {
          ...r,
          items: [...current.items, ...added],
          more: !!r.more && added.length > 0,
        };
      });
    } catch (e) {
      if (!request.signal.aborted) {
        setPageFailed(true);
        tell((e as Error).message);
      }
    } finally {
      if (pageRequest.current === request) {
        pageRequest.current = null;
        setPaging(false);
      }
    }
  }
  useEffect(() => {
    const target = nextPage.current;
    if (
      !home ||
      !target ||
      loading ||
      paging ||
      pageFailed ||
      !data.more ||
      !window.IntersectionObserver
    )
      return;
    let active = true;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (active && entry.isIntersecting) void more();
      },
      { rootMargin: "0px 0px 600px" },
    );
    observer.observe(target);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [location, loading, paging, pageFailed, data.more, items.length]);
  useEffect(() => {
    if (modal === "find" && selected) {
      const current = items.find((i) => i.id === selected.id);
      if (current) pick(current);
    }
  }, [items]);
  function inspect(item: Find) {
    pick(item);
    popup("find");
  }
  function random() {
    const other = items.filter((i) => i.id !== selected?.id);
    inspect(other[Math.floor(Math.random() * other.length)] || items[0]);
  }
  async function vote(item: Find) {
    voting(true);
    try {
      const { seconds, voted, me } = await api<{
        seconds: Find["seconds"];
        voted: number;
        me: Member;
      }>("vote", {
        id: item.id,
        on: !item.voted,
      });
      if (window.location.href !== location) return;
      const updated = { ...item, seconds, voted };
      set((d) => ({
        ...d,
        me,
        items:
          seconded && !voted
            ? d.items.filter((i) => i.id !== item.id)
            : d.items.map((i) => (i.id === item.id ? updated : i)),
      }));
      pick((current) => (current?.id === item.id ? updated : current));
      tell(voted ? "You seconded this find." : "Second withdrawn.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        set((d) => ({ ...d, me: null }));
        pick(item);
        signIn(item.voted ? "account" : "vote");
      } else tell((e as Error).message);
    } finally {
      voting(false);
    }
  }
  function link(path: string, children: ReactNode, cls = "") {
    return (
      <a
        className={cls}
        href={path}
        aria-current={cls === "active" || cls === "chosen" ? "page" : undefined}
        onClick={(e) => {
          if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
            e.preventDefault();
            go(path);
          }
        }}
      >
        {children}
      </a>
    );
  }
  function second(item: Find) {
    const own = me?.id === item.collector;
    const count = publicSeconds(item.seconds);
    return (
      <button
        className="second"
        disabled={busy || offline || own}
        aria-pressed={!!item.voted}
        onClick={() => {
          if (me) void vote(item);
          else {
            pick(item);
            signIn("vote");
          }
        }}
        title={
          own
            ? "Your own nomination"
            : item.voted
              ? "Withdraw second"
              : "Second this nomination"
        }
      >
        <ArrowBigUp size={19} fill={item.voted ? "currentColor" : "none"} />
        {item.voted ? "Seconded" : "Second"}
        {count !== null && count > 0 && <span>{count}</span>}
      </button>
    );
  }
  function card(item: Find) {
    const daily = home && item.id === data.launch?.dailyId;
    return (
      <article className={daily ? "card dailyPick" : "card"} key={item.id}>
        {launchMode && item.featured > 0 && (
          <div className="pickLabel">
            <Pixel kind="Star" size={18} />
            {daily ? "Today’s curator pick" : "Curator’s pick"}
          </div>
        )}
        <InlinePost item={item}>
          <PostMetadata item={item} />
          <button className="post" onClick={() => inspect(item)}>
            <strong>{item.title || item.creator}</strong>
            <span>{item.title ? item.creator : item.url}</span>
          </button>
        </InlinePost>
        <div className="row foot">
          {second(item)}
          <div className="line">
            <a
              className="detailLink"
              href={item.url}
              aria-label={"Open original on " + item.platform}
              target="_blank"
              rel="noopener noreferrer"
            >
              Original <ArrowUpRight size={16} />
            </a>
            <button
              type="button"
              className="icon"
              aria-label={"Details for " + item.creator}
              title="Find details"
              onClick={() => inspect(item)}
            >
              <Ellipsis size={20} />
            </button>
          </div>
        </div>
      </article>
    );
  }
  function exhibit(item: Find) {
    return (
      <div className="stack exhibit">
        <InlinePost item={item}>
          <div className="stack">
            <PostMetadata item={item} />
            <h3>{item.title || item.creator}</h3>
            {item.title && <b className="byline">{item.creator}</b>}
          </div>
        </InlinePost>
        {item.collector !== "museum" && (
          <span className="byline">
            Collected by{" "}
            {link("/collector/" + item.collector, item.name, "textlink")}
          </span>
        )}
        <Original item={item} />
        {item.award && (
          <div className="award">
            <Pixel kind={item.trophy!} size={26} />
            {item.award}
          </div>
        )}
        <div className="row actions">
          {second(item)}
          <div className="line">
            <button
              className="detailLink"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    window.location.origin + "/find/" + item.id,
                  );
                  tell("Museum link copied.");
                } catch {
                  go("/find/" + item.id);
                }
              }}
            >
              <Link2 size={17} /> Copy link
            </button>
            <button
              className="icon"
              aria-label="Report this find"
              title="Report this find"
              onClick={() => {
                pick(item);
                me ? popup("report") : signIn("report");
              }}
            >
              <Flag size={17} />
            </button>
          </div>
        </div>
      </div>
    );
  }
  const entry = (
    <button
      className="btn pink submit"
      onClick={() => (me ? popup("submit") : signIn("submit"))}
    >
      <Plus size={19} strokeWidth={2.6} />
      Submit a find
    </button>
  );
  return (
    <>
      <header ref={header}>
        <div className="bar">
          {link(
            "/",
            <>
              <img src="/brain.svg" width="48" alt="" />
              MUHB
            </>,
            "logo",
          )}
          <nav
            id="site-navigation"
            aria-label="Main"
            className={menu === "mobile" ? "shown" : ""}
          >
            {link("/", "Home", home ? "active" : "")}
            {link(
              "/hall-of-fame",
              <>
                <Pixel kind="Cup" size={21} /> Hall of Fame
              </>,
              hall ? "active" : "",
            )}
            <button onClick={() => popup("about")}>About</button>
            {me?.curator &&
              link("/review", "Curator desk", isAdmin ? "active" : "")}
            <div className="mobileAccount">
              {me ? (
                link("/profile", "My collection")
              ) : (
                <button onClick={() => signIn("account")}>Sign in</button>
              )}
            </div>
          </nav>
          <div className="tools">
            <button
              className="icon"
              aria-label="Search"
              onClick={() => popup("search")}
            >
              <Search size={22} />
            </button>
            {me ? (
              link(
                "/profile",
                <UserRound size={22} aria-label="Collector profile" />,
                "icon person",
              )
            ) : (
              <button
                className="textlink person"
                onClick={() => signIn("account")}
              >
                Sign in
              </button>
            )}
            {entry}
            <button
              className="icon burger"
              aria-label="Menu"
              aria-controls="site-navigation"
              aria-expanded={menu === "mobile"}
              onClick={() => setMenu(menu === "mobile" ? "" : "mobile")}
            >
              {menu === "mobile" ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main>
        {home && <Hero open={() => popup("announcement")} />}
        <section
          ref={archive}
          id={home ? "archive" : undefined}
          className={"wrap " + (home ? "picks" : "inner")}
        >
          {detail ? (
            link(
              items[0]
                ? platformPaths.find((p) => p.name === items[0].platform)
                    ?.path || "/#archive"
                : "/#archive",
              <>
                <ArrowLeft size={17} /> {items[0]?.platform || "The archive"}
              </>,
              "detailLink",
            )
          ) : (
            <div className="row heading">
              <h2>
                {home && <Pixel kind="Star" size={32} />}
                {hall && <Pixel kind="Cup" size={40} />}
                {sectionTitle}
              </h2>
              {home && data.launch && (
                <div className="preserved">
                  <strong>{data.launch.total.toLocaleString("en-US")}</strong>{" "}
                  {data.launch.total === 1 ? "discovery" : "discoveries"}{" "}
                  preserved
                </div>
              )}
              {home ? (
                <div className="feedTools">
                  <div className="sortControl">
                    <ArrowDownWideNarrow
                      className="sortIcon"
                      size={18}
                      aria-hidden="true"
                    />
                    <select
                      className="order"
                      aria-label="Sort posts"
                      value={sort}
                      onChange={(e) =>
                        chooseFeed(activePlatform.slug, e.target.value)
                      }
                    >
                      <option value="new">Newest finds</option>
                      <option value="featured">Featured first</option>
                      <option value="top">Most seconded</option>
                      <option value="old">Oldest posts</option>
                    </select>
                    <ChevronDown
                      className="sortChevron"
                      size={16}
                      strokeWidth={2.5}
                      aria-hidden="true"
                    />
                  </div>
                  <button
                    className="btn shuffle"
                    disabled={loading || !items.length}
                    onClick={random}
                  >
                    <Shuffle size={17} />
                    Random find
                  </button>
                </div>
              ) : mine && me ? (
                <button className="btn" onClick={() => popup("profile")}>
                  Edit name
                </button>
              ) : null}
            </div>
          )}
          {home && (
            <div
              className="pickPlatforms"
              role="group"
              aria-label="Filter posts by platform"
            >
              {platformPaths.map(({ name, slug }) => (
                <button
                  key={slug}
                  aria-pressed={slug === activePlatform.slug}
                  onClick={() => chooseFeed(slug, sort)}
                >
                  <Platform name={name} />
                </button>
              ))}
            </div>
          )}
          {page === "search" && <SearchForm key={q} go={go} initial={q} />}
          {mine && me && (
            <>
              <p className="profileInfo">
                Signed in as <strong>{me.name}</strong> ·{" "}
                <button className="textlink" onClick={signOut}>
                  Sign out
                </button>
              </p>
              <div className="tabs">
                {me.curator && link("/review", "Curator desk")}
                {link("/profile", "Nominations", !seconded ? "chosen" : "")}
                {link(
                  "/profile?view=seconded",
                  "Seconded",
                  seconded ? "chosen" : "",
                )}
              </div>
            </>
          )}
          {hall && (
            <p className="intro">
              Pick a trophy to see what earned it. After the opening curator
              awards, a curator can induct a find once {secondsNeeded} visitors
              have seconded it.
            </p>
          )}
          {canReview && (
            <div className="tabs">
              {["pending", "verify", "reports", "eligible"].map((v) => (
                <span key={v}>
                  {link(
                    "/review?view=" + v,
                    v === "eligible"
                      ? "Hall candidates"
                      : v === "pending"
                        ? "Pending"
                        : v === "verify"
                          ? "Needs verification"
                          : "Reports",
                    view === v ? "chosen" : "",
                  )}
                </span>
              ))}
              <button onClick={signOut}>Sign out</button>
            </div>
          )}
          {offline && (
            <p className="error" role="status">
              Live archive paused. You can still browse the opening collection.
              Voting and submissions need a live connection.{" "}
              <button className="textlink" onClick={reload}>
                Reconnect
              </button>
            </p>
          )}
          {loading ? (
            <p role="status">Unearthing finds…</p>
          ) : error ? (
            <div className="empty">
              {error}{" "}
              <button className="textlink" onClick={reload}>
                Try again
              </button>
            </div>
          ) : isAdmin && !canReview ? (
            <div className="empty">
              {link("/", "Back to the museum", "btn")}
            </div>
          ) : mine && !me ? (
            <div className="empty">
              <Pixel kind="Brain" size={62} />
              <h3>Sign in to see your collection</h3>
              <button className="btn pink" onClick={() => signIn("account")}>
                Sign in with Google
              </button>
            </div>
          ) : !items.length ? (
            <div className="empty">
              <Pixel kind="Brain" size={62} />
              <h3>
                {isAdmin
                  ? "Queue clear"
                  : detail
                    ? "This find isn’t on display."
                    : seconded
                      ? "You haven’t seconded any finds yet."
                      : page === "search" && q
                        ? "No matching finds."
                        : mine
                          ? "No nominations yet."
                          : "No finds here yet."}
              </h3>
              {!isAdmin &&
                (detail || seconded ? (
                  link("/#archive", "Explore the archive", "btn")
                ) : page === "search" && q ? (
                  <div className="line emptySearch">
                    {link("/search", "Clear search", "btn")}
                    {entry}
                  </div>
                ) : (
                  entry
                ))}
            </div>
          ) : detail ? (
            <div className="single">{exhibit(items[0])}</div>
          ) : hall ? (
            <div className="shelf">
              {items.map((i) => (
                <button key={i.id} onClick={() => inspect(i)}>
                  <Trophy item={i} />
                  <strong>{i.award}</strong>
                  <small>
                    {i.creator} ·{" "}
                    {i.collector === "museum"
                      ? "Curator award"
                      : "Community award"}
                  </small>
                </button>
              ))}
            </div>
          ) : mine && !seconded ? (
            <div>
              {items.map((i) =>
                i.status === "published" ? (
                  <div className="publishedRecord" key={i.id}>
                    <b>Published</b>
                    {card(i)}
                  </div>
                ) : (
                  <article className="record" key={i.id}>
                    <div className="row">
                      <Platform name={i.platform} />
                      <b>{i.status}</b>
                    </div>
                    {i.status === "pending" && (
                      <small>
                        {i.screening === "checking"
                          ? "Checking the source…"
                          : i.screening === "verify"
                            ? "A curator will verify the details."
                            : "Awaiting a curator’s decision."}
                      </small>
                    )}
                    {(i.title || i.creator) && <h3>{i.title || i.creator}</h3>}
                    <a
                      className="textlink"
                      href={i.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {i.url}
                    </a>
                    {i.reason && <p>{i.reason}</p>}
                  </article>
                ),
              )}
            </div>
          ) : isAdmin ? (
            items.map((i) => (
              <Review
                key={i.id + "-" + i.screening}
                item={i}
                view={view}
                done={reload}
              />
            ))
          ) : (
            <Picks>{items.map(card)}</Picks>
          )}
          {data.more && !loading && (
            <button
              ref={nextPage}
              className="btn more"
              disabled={paging}
              onClick={more}
            >
              {paging ? "Loading…" : pageFailed ? "Try again" : "Load more"}
            </button>
          )}
          {home && <BackToTop />}
        </section>
      </main>
      <footer>
        <div className="wrap row">
          <span>
            <img src="/brain.svg" alt="" width="31" /> {title}
          </span>
          <div className="line">
            <button onClick={() => popup("about")}>About</button>
            <a href="/privacy">Privacy</a>
          </div>
        </div>
      </footer>
      {modal && (
        <Dialog
          key={modal}
          title={modal === "find" ? "Find details" : modal}
          close={close}
        >
          {modal === "signin" ? (
            <GoogleSignIn intent={intent} done={signedIn} />
          ) : modal === "search" ? (
            <div className="stack">
              <h2>Search the archive</h2>
              <SearchForm go={go} />
            </div>
          ) : modal === "about" || modal === "announcement" ? (
            <div className="stack">
              <Pixel kind="Brain" size={56} />
              <h2>{modal === "about" ? "About the museum" : "The cutoff"}</h2>
              <p>
                {title} collects remarkable things people posted before ChatGPT
                launched. The clock stops at Sam Altman’s announcement on
                November 30, 2022 at 19:38:38.421 UTC.
              </p>
              <a
                href={announcement}
                target="_blank"
                rel="noreferrer"
                className="detailLink"
              >
                Read the announcement <ArrowUpRight size={17} />
              </a>
              <p>
                Just submit the original link. Curators verify the creator and
                publication date before a find goes on display.
              </p>
              <p>
                Give a find your second to put it in the running. Once{" "}
                {secondsNeeded} visitors second a nomination, curators can award
                it a place in the Hall of Fame. Each Google account gets one
                second per find, and you can withdraw it.{" "}
                {launchMode && (
                  <>
                    Vote counts appear once {secondsNeeded} people have seconded
                    a find. Each platform gets a new curator pick every day.
                  </>
                )}
              </p>
              <p>
                Use the flag on any find to report a broken link, request a
                correction or ask for removal. Previews connect to the original
                platform as you scroll.
              </p>
              <button className="btn pink" onClick={() => go("/#archive")}>
                Explore the archive <ChevronRight size={18} />
              </button>
            </div>
          ) : modal === "find" ? (
            selected && exhibit(selected)
          ) : (
            <SendForm
              mode={modal}
              me={me}
              go={go}
              done={done}
              item={selected}
              expired={() => {
                set((d) => ({ ...d, me: null }));
                signIn(modal === "profile" ? "account" : modal);
              }}
            />
          )}
          {toast && (
            <div role="status" className="toast">
              {toast}
            </div>
          )}
        </Dialog>
      )}
      {toast && !modal && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
