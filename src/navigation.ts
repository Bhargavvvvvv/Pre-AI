import { boards, defaultFeedOrder } from "../shared/archive.ts";

export const platformPaths = boards.map((name) => {
  const slug = name.toLowerCase().replace(" ", "-");
  return { name, slug, path: "/" + slug };
});

export const reviewViews = ["pending", "verify", "reports", "eligible"];
export function reviewPath(view: string) {
  return view === "pending" ? "/review" : "/review/" + view;
}

type Options = { sort?: string; q?: string };

// Keep temporary choices on their history entry. Also accept links shared
// before platform tabs and account views had their own paths.
export function routeFor(url: URL, saved: Options | null = null) {
  const [, section, segment = ""] = url.pathname.split("/");
  const params = url.searchParams;
  const legacy = section === "boards";
  const platform = platformPaths.find((p) => p.slug === section);
  const home = !section || legacy || !!platform;
  const requestedPlatform =
    platform ??
    platformPaths.find(
      (p) => p.slug === (legacy && segment ? segment : params.get("platform")),
    );
  const activePlatform = requestedPlatform ?? platformPaths[0];
  const order = params.get("sort") ?? saved?.sort;
  const sort =
    home && order && ["new", "old", "featured", "top"].includes(order)
      ? order
      : home
        ? defaultFeedOrder
        : "new";
  const q = section === "search" ? (params.get("q") ?? saved?.q ?? "") : "";
  const tab = segment || params.get("view") || "";
  const view =
    section === "review" && reviewViews.includes(tab)
      ? tab
      : section === "profile" && tab === "seconded"
        ? "seconded"
        : "pending";
  let path = url.pathname.replace(/\/+$/, "") || "/";
  if (home) {
    path = requestedPlatform?.path ?? "/";
  } else if (section === "profile") {
    path = view === "seconded" ? "/profile/seconded" : "/profile";
  } else if (section === "review") {
    path = reviewPath(view);
  }
  return {
    path,
    page: home ? "" : section,
    id: segment,
    activePlatform,
    sort,
    view,
    q,
    jump: home && (legacy || url.hash === "#archive"),
  };
}

export function currentLocation() {
  const url = new URL(window.location.href);
  const route = routeFor(url, history.state);
  if (url.pathname !== route.path || url.search || url.hash) {
    history.replaceState({ sort: route.sort, q: route.q }, "", route.path);
  }
  return route;
}

export function navigate(path: string, options: Options = {}) {
  const route = routeFor(new URL(path, window.location.origin), options);
  history.pushState(options, "", route.path);
  return route;
}
