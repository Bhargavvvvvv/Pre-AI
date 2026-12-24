import { getMember, type AuthEnv } from "../../server/auth";

export const onRequest: PagesFunction<AuthEnv> = async ({
  request,
  env,
  next,
}) => {
  const member = await getMember(request, env);
  if (!member?.curator) {
    return new Response(
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page not found</title><h1>Page not found</h1><a href="/">Back to the museum</a>',
      {
        status: 404,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "private, no-store",
          "Content-Security-Policy":
            "default-src 'none'; frame-ancestors 'none'",
        },
      },
    );
  }
  const asset = await next();
  const response = new Response(asset.body, asset);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
};
