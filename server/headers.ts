// Pages Functions must also set policy on responses they generate. The
// application shell uses the same policy as public/_headers (tested together).
export const shellPolicy = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "connect-src 'self' https://accounts.google.com/gsi/ https://api.stackexchange.com",
  "img-src 'self' data: https://i.ytimg.com",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "frame-src https://accounts.google.com/gsi/ https://www.youtube-nocookie.com https://www.instagram.com https://platform.twitter.com",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

export function privateHeaders(existing?: Headers) {
  const headers = new Headers(existing);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  if (!headers.has("Content-Security-Policy"))
    headers.set(
      "Content-Security-Policy",
      existing ? shellPolicy : "default-src 'none'; frame-ancestors 'none'",
    );
  return headers;
}
