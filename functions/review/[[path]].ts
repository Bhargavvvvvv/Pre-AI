import { getMember, type AuthEnv } from "../../server/auth.ts";
import { privateHeaders } from "../../server/headers.ts";

export const onRequest: PagesFunction<AuthEnv> = async ({
  request,
  env,
  next,
}) => {
  const member =
    request.method === "GET" || request.method === "HEAD"
      ? await getMember(request, env)
      : null;
  if (!member?.curator) {
    const headers = privateHeaders();
    headers.set("Content-Type", "text/html; charset=utf-8");
    return new Response(
      request.method === "HEAD"
        ? null
        : '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page not found</title><h1>Page not found</h1><a href="/">Back to the museum</a>',
      { status: 404, headers },
    );
  }
  const asset = await next();
  return new Response(asset.body, {
    status: asset.status,
    statusText: asset.statusText,
    headers: privateHeaders(asset.headers),
  });
};
