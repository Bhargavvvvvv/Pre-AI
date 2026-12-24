// Use synthetic GET keys on this deployment's own host. Never copy request
// headers, cookies, client-supplied query strings or final responses into cache.
function edge() {
  return (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)
    ?.default;
}
function epochKey(origin: string) {
  return new Request(origin + "/api/_internal/v1/revision");
}
// Rotate the local key on moderation, including all pages and summary variants.
// Elsewhere, entries expire on their normal short TTL. The marker must live
// longer than every entry it supersedes.
export async function invalidateFeeds(origin: string) {
  try {
    await edge()?.put(
      epochKey(origin),
      Response.json(crypto.randomUUID(), {
        headers: { "Cache-Control": "public, max-age=120" },
      }),
    );
  } catch {
    console.warn("Local cache refresh failed");
  }
}
export async function revision(origin: string) {
  try {
    const marker = await edge()?.match(epochKey(origin));
    if (marker) return await marker.json<string>();
  } catch {
    // Use the time-limited default namespace.
  }
  return "base";
}

export async function cachedPublic<T>(
  origin: string,
  parts: (string | number)[],
  ttl: number,
  load: () => Promise<T>,
  waitUntil: (task: Promise<unknown>) => void,
) {
  const key = new Request(
    origin + "/api/_internal/v1/" + parts.map(encodeURIComponent).join("/"),
  );
  const cache = edge();
  try {
    const hit = await cache?.match(key);
    if (hit) return { value: await hit.json<T>(), status: "HIT" };
  } catch {
    // A transient cache failure must not make the archive inaccessible.
  }
  const value = await load();
  if (cache && value != null) {
    const entry = Response.json(value, {
      headers: { "Cache-Control": "public, max-age=" + ttl },
    });
    waitUntil(
      cache.put(key, entry).catch(() => {
        console.warn("Public cache write failed", parts[0]);
      }),
    );
  }
  return { value, status: "MISS" };
}
