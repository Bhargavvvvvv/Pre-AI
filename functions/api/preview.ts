import { providerRequest } from "../../server/metadata";
import { parseSource } from "../../shared/archive";
import { cachedPublic, revision } from "../../server/edge";

// Only ask the platform about a published permalink. Never relay provider HTML.
async function preview(db: D1Database, id: string) {
  const post = await db
    .prepare(
      "SELECT url FROM finds WHERE id=? AND status='published' AND platform IN ('Reddit','TikTok')",
    )
    .bind(id)
    .first<{ url: string }>();
  if (!post) return;
  const source = parseSource(post.url);
  const reddit = source.platform === "Reddit";
  if (!reddit && source.platform !== "TikTok") return;
  const endpoint = reddit
    ? "https://www.reddit.com/oembed"
    : "https://www.tiktok.com/oembed";
  const response = await providerRequest(
    endpoint + "?url=" + encodeURIComponent(source.url),
  );
  const data = await response.json<{
    title?: unknown;
    thumbnail_url?: unknown;
  }>();
  if (reddit && typeof data.title === "string" && data.title.trim())
    return { title: data.title.slice(0, 500) };
  if (!reddit && typeof data.thumbnail_url === "string") {
    const image = new URL(data.thumbnail_url);
    if (
      image.protocol === "https:" &&
      !image.port &&
      !image.username &&
      !image.password &&
      image.hostname.endsWith(".tiktokcdn.com")
    )
      return { image: image.href };
  }
}
export const onRequestGet: PagesFunction<{ DB: D1Database }> = async ({
  request,
  env,
  waitUntil,
}) => {
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const unavailable = () => Response.json({}, { status: 404 });
  if (!id || !/^[\w-]{1,64}$/.test(id)) return unavailable();
  try {
    const epoch = await revision(url.origin);
    const { value } = await cachedPublic(
      url.origin,
      ["preview", epoch, id],
      60,
      () => preview(env.DB, id),
      waitUntil,
    );
    if (value)
      return Response.json(value, {
        headers: {
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
  } catch {
    // Removed posts and unavailable providers use the archived excerpt.
  }
  return unavailable();
};
