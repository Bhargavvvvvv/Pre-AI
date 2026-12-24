import { providerRequest } from "../../server/metadata";
import { parseSource } from "../../shared/archive";

// Only ask the platform about a published permalink. Never relay provider HTML.
export const onRequestGet: PagesFunction<{ DB: D1Database }> = async ({
  request,
  env,
}) => {
  const id = new URL(request.url).searchParams.get("id");
  const unavailable = () => Response.json({}, { status: 404 });
  if (!id || id.length > 64) return unavailable();
  const post = await env.DB.prepare(
    "SELECT url FROM finds WHERE id=? AND status='published' AND platform IN ('Reddit','TikTok')",
  )
    .bind(id)
    .first<{ url: string }>();
  if (!post) return unavailable();
  try {
    const source = parseSource(post.url);
    const reddit = source.platform === "Reddit";
    if (!reddit && source.platform !== "TikTok") return unavailable();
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
    const headers = {
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    };
    if (reddit && typeof data.title === "string" && data.title.trim())
      return Response.json({ title: data.title.slice(0, 500) }, { headers });
    if (!reddit && typeof data.thumbnail_url === "string") {
      const image = new URL(data.thumbnail_url);
      if (
        image.protocol === "https:" &&
        !image.port &&
        !image.username &&
        !image.password &&
        image.hostname.endsWith(".tiktokcdn.com")
      )
        return Response.json({ image: image.href }, { headers });
    }
  } catch {
    // Removed posts and unavailable providers use the archived excerpt.
  }
  return unavailable();
};
