// Use existing Wrangler credentials locally. Send only to Cloudflare's own
// analytics endpoint. Never ship a reporting token to Pages or the browser.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

function wrangler(...args) {
  const result = execFileSync(
    resolve("node_modules/.bin/wrangler"),
    [...args, "--json"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
    },
  );
  return JSON.parse(result);
}
async function usage() {
  const accounts = process.env.CLOUDFLARE_ACCOUNT_ID
    ? []
    : wrangler("whoami").accounts;
  const account =
    process.env.CLOUDFLARE_ACCOUNT_ID ||
    (accounts.length === 1 && accounts[0].id);
  if (!account) throw Error("Set CLOUDFLARE_ACCOUNT_ID for this account.");
  const token =
    process.env.CLOUDFLARE_API_TOKEN || wrangler("auth", "token").token;
  if (!token)
    throw Error(
      "Sign in to Wrangler or configure a Cloudflare analytics token.",
    );
  const since = new Date().toISOString().slice(0, 10) + "T00:00:00Z";
  const query = `query Usage($account: String!, $start: Time!) {
    viewer { accounts(filter: {accountTag: $account}) {
      pages: pagesFunctionsInvocationsAdaptiveGroups(limit: 1, filter:{datetime_geq:$start}) {sum{requests errors}}
      workers: workersInvocationsAdaptive(limit: 1, filter:{datetime_geq:$start}) {sum{requests errors}}
      d1: d1AnalyticsAdaptiveGroups(limit: 1, filter:{datetime_geq:$start}) {sum{rowsRead rowsWritten}}
    } }
  }`;
  const result = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ query, variables: { account, start: since } }),
  });
  if (!result.ok)
    throw Error("Cloudflare analytics returned HTTP " + result.status);
  const { data, errors } = await result.json();
  if (errors?.length || !data?.viewer?.accounts?.length)
    throw Error(
      "Cloudflare analytics unavailable. Check account analytics read access.",
    );
  const { pages, workers, d1 } = data.viewer.accounts[0];
  const p = pages[0]?.sum,
    w = workers[0]?.sum,
    db = d1[0]?.sum;
  console.log("Account-wide estimates since " + since + " (analytics may lag)");
  function budget(label, used, limit) {
    const percent = (used * 100) / limit;
    console.log(
      label +
        "  " +
        used.toLocaleString("en-US") +
        " / " +
        limit.toLocaleString("en-US") +
        "  " +
        percent.toFixed(2) +
        "%" +
        (percent >= 80 ? "  WARNING" : ""),
    );
    if (percent >= 80) process.exitCode = 2;
  }
  budget(
    "Pages Functions + Workers",
    (p?.requests ?? 0) + (w?.requests ?? 0),
    100000,
  );
  budget("D1 rows read", db?.rowsRead ?? 0, 5000000);
  budget("D1 rows written", db?.rowsWritten ?? 0, 100000);
  console.log(
    "Function and Worker errors  " + ((p?.errors ?? 0) + (w?.errors ?? 0)),
  );
}
usage().catch((error) => {
  console.error(
    error.cmd || error instanceof SyntaxError
      ? "Unable to read Wrangler credentials. Check wrangler login."
      : error.message,
  );
  process.exitCode = 1;
});
