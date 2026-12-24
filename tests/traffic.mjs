// Only target the local Wrangler server. No logins, writes, embeds or redirects.
import { Agent, get } from "node:http";
const origin = "http://127.0.0.1:8788";
const feed = "/api/finds?board=Twitter&sort=featured";
const visitors = Array.from(
  { length: 500 },
  () => new Agent({ keepAlive: true, maxSockets: 1 }),
);
function read(agent, path) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const req = get(origin + path, { agent }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      res.on("error", reject);
      res.on("end", () => {
        try {
          if (res.statusCode !== 200) throw Error("HTTP " + res.statusCode);
          if (path === feed) {
            const data = JSON.parse(text);
            if (
              data.me !== null ||
              data.items.length !== 12 ||
              data.items.some(
                (row) =>
                  row.voted ||
                  row.platform !== "Twitter" ||
                  row.status !== "published",
              )
            )
              throw Error("Unexpected feed");
          }
          resolve({
            duration: performance.now() - start,
            hit: res.headers["x-feed-cache"] === "HIT",
            reused: req.reusedSocket,
          });
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.setTimeout(15000, () => req.destroy(Error("Timeout")));
  });
}
async function burst(label) {
  const results = await Promise.allSettled(
    visitors.map((agent) => read(agent, feed)),
  );
  const ok = results
    .filter((r) => r.status === "fulfilled")
    .map((r) => r.value)
    .sort((a, b) => a.duration - b.duration);
  const errors = results
    .filter((r) => r.status === "rejected")
    .map((r) => r.reason.code || r.reason.message);
  if (errors.length) process.exitCode = 1;
  console.log(label, {
    success: ok.length,
    errors: errors.length,
    reasons: [...new Set(errors)],
    cacheHits: ok.filter((r) => r.hit).length,
    reusedSockets: ok.filter((r) => r.reused).length,
    p95ms: Math.round(ok[Math.ceil(0.95 * ok.length) - 1]?.duration),
  });
}
try {
  if (process.argv.includes("--fresh")) await burst("New connections");
  else {
    for (let i = 0; i < visitors.length; i += 25)
      await Promise.all(
        visitors.slice(i, i + 25).map((agent) => read(agent, "/brain.svg")),
      );
    await burst("Open connections");
    await burst("Repeat");
  }
} finally {
  for (const agent of visitors) agent.destroy();
}
