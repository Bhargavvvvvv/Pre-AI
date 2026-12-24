# Running Pre-AI

[← Back to the museum](../README.md)

The site runs as a Vite/React application on Cloudflare Pages. Pages Functions handle `/api/*` and guard the private `/review` route. D1 stores nominations, collector credentials, seconds, awards, reports and rate limits. The site has no dependency on paid social APIs, an email service or a custom domain.

## Local development

Use Node 24 or 25 and npm. You can browse the opening collection without credentials. Before enabling sign-in, generate a private random secret for rate limiting. Keep `.dev.vars` out of Git.

```sh
npm ci
test -f .dev.vars || (umask 077; printf 'ADMIN_KEY=%s\n' "$(openssl rand -hex 32)" > .dev.vars)
npm run dev
```

Open [the museum](http://localhost:8788) and sign in with Google. The [curator desk](http://localhost:8788/review) is visible only to the configured curator. The existing `ADMIN_KEY` variable is used only to hash rate-limit identifiers. It cannot grant access.

If `ADMIN_KEY` is missing or blank, sign-in, submissions, profile edits, voting and reporting return HTTP 503. Browsing and sign-out still work. Restore the environment's secret before reopening these actions.

`npm run dev` applies pending local migrations, builds the browser bundle and serves it with Wrangler. The local database persists under `.wrangler/state`. Run `npm run build` after frontend edits and refresh the browser. The Pages server watches the Functions directory. Serve only `dist` as public assets.

## Google sign-in

Use separate web clients for development and production. See [security operations](security-operations.md) for the approved origins, access changes, account deletion and recovery. The [threat model](../THREAT-MODEL.md) lists the controls to preserve when changing the application.

Browsing, search, shared links and public collector pages are open. Submitting, seconding, withdrawing a second, reporting and editing a collector name require a signed-in session. Without a configured web client, browsing remains available and sign-in is disabled.

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), select or create a project. Complete the branding and audience setup. For an app in testing, add the intended test accounts if prompted.
2. Create an OAuth client of type **Web application**. Under **Authorized JavaScript origins**, add `http://localhost` and `http://localhost:8788`. Use the Google Identity Services popup and callback. No redirect URI or client secret is needed for this integration. See [Google’s setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
3. Add a line to the local `.dev.vars` file with `GOOGLE_CLIENT_ID=your-public-web-client-id.apps.googleusercontent.com`, preserving `ADMIN_KEY`. Restart the dev server. Open the museum at [localhost](http://localhost:8788), choose **Sign in**, and use a test account.
4. Once the final Pages address is chosen, authorize the exact HTTPS origin on the production web client and set `GOOGLE_CLIENT_ID` in the Pages production environment before deploying. Only add trusted origins.

The Google library loads on demand. The backend [verifies each ID token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) against Google’s signing keys, issuer, audience, timestamps and a five-minute, single-use challenge. D1 uses Google's stable subject identifier for account matching. The public profile uses a museum alias. The session cookie is HTTP-only, host-only and secure on HTTPS. Sign out from My collection to revoke the current browser session. Tests use disposable signing keys and an isolated mock identity provider.

### Curator access

Set `GOOGLE_CURATOR_EMAIL` in the private `.dev.vars` file to the curator’s primary Gmail address and restart Wrangler. On the first sign-in with that verified address, the server binds a hash of the address to the collector’s Google account. A different Google account cannot claim that binding. Existing sessions need a fresh sign-in to gain access. The address stays out of the browser bundle and public profiles.

After signing in, use **Curator desk** in the navigation or **My collection**. Sign out to end access on that browser. Removing the setting and restarting or redeploying disables Google curator access for all sessions. For everyone else, both the desk and its API return HTTP 404. Signing out clears the desk in other open tabs in the same browser.

## Launch mode

With `launchMode` enabled in `shared/archive.ts`, the homepage shows the total number of published finds. The default **Featured first** sort leads with one daily pick for each platform. Use **Include in curator’s picks** during review to add a find to the rotation. The selection advances at midnight UTC in a stable order by find ID. A platform with a single featured post keeps that pick until the pool grows.

Public totals below five are hidden, including when someone withdraws a vote. Collectors still see **Seconded** on their own votes. Moderation uses exact counts. To end launch mode, set `launchMode` to `false`, rebuild and redeploy. The default sort returns to newest first and positive counts are visible immediately. All votes and curator selections are retained.

## Curation

Each metadata response is limited to 256 KiB for JSON or 2 MiB for HTML. If a response exceeds its limit, check the original manually in **Needs verification**. JSON forms are limited to 8 KiB.

- The opening collection has 95 finds, with 35 from Instagram, 20 from Twitter, 20 from YouTube and 20 from Stack Exchange. Two have curator awards. Only votes from signed-in collectors count toward rankings and awards. Each record links to its original. The museum’s own nominations are credited to Museum curators.
- [Sam Altman’s announcement](https://x.com/sama/status/1598038815599661056) is the exclusive upper bound. The server checks UTC values before accepting dates. The database also enforces a published-date constraint. A date without a time works through November 29, 2022. On November 30 use a full UTC timestamp such as `2022-11-30T19:38:38.420Z`. The next millisecond is too late.
- Visitors submit only the original permalink. The server ignores any supplied creator or date. It extracts details from the URL, saves the nomination and looks up missing or unconfirmed attribution in the background. A failed provider request leaves the find pending. YouTube comment links never inherit video metadata. Instagram media IDs can suggest a day for review. This estimate cannot establish the exact publication time.
- D1 enforces unique source IDs. Only the winning submission starts background checks. The Pages Function uses public provider metadata to look for an author, publication date, original wording and an embed. It only stores a short plain-text excerpt. An offered embed can still fail in the visitor’s browser. Links that encode a disallowed date are refused immediately. If a provider later confirms an ineligible date, the collector sees the rejection in My collection.
- Open Pending to see all nominations. Ready for review includes a preview and the results of the checks. Approve publishes with the recorded evidence. Reject is immediate and can optionally include a note. Use Edit details and display options to change the excerpt, mark protected music or feature the find. Changing the creator or date of a ready post requires new evidence.
- The desk sends the current screening attempt with each pending decision. If another tab starts a new check, refresh the queue and read the updated result before deciding. Duplicate links to unpublished posts receive the same message regardless of review status.
- Needs verification filters the same queue to missing or uncertain information and manually flagged finds. Open the original, supply missing details and choose Confirm and approve to record your verification. A separate note is optional. Run checks again retries provider lookups. Blocked requests never count as proof that a post is ineligible. A check interrupted for more than 30 seconds can restart when the curator or collector views the queue. No scheduled job is required. Only a moderator can publish a find.
- A public profile lists published finds. The private My collection page also shows pending, removed and declined items. The private Seconded tab lists published posts you have seconded. Sessions expire after 30 days. Sign in with the same Google account to access the collection from another browser.
- Each collector can second a find once, can withdraw their second, and cannot second their own nomination. D1 enforces one second per Google account for a given find across devices. A person using multiple Google accounts could still cast multiple votes. Hourly sign-in limits use a rotating network identifier. Signed-in actions use a separate hourly limit for each collector and action. The voting limit is 120 requests per collector per UTC hour, including withdrawals and retries. Five seconds qualify a find for Hall candidates. Select a trophy and write a unique award title to induct it. Adjust the threshold in `shared/archive.ts`.
- Reports covers unavailable originals, removal requests and attribution disputes. Dismiss invalid reports or remove a find with a reason. Removal hides the record while retaining the source key to avoid another nomination of the same URL. Use Correct this find to fix attribution, date, excerpt, or music restrictions without losing votes or awards. Supply verification evidence to close the reports. Changing the original link itself requires a separate data migration.
- The homepage shows every published find for the selected platform. It loads 12 at a time as visitors scroll. Older board URLs open the matching homepage feed. Embeds load near the viewport on the homepage, in search, on profiles and on individual finds. Twitter, Instagram and YouTube use sandboxed platform frames. A provider error or a 10-second timeout reveals the archived wording.
- Share a platform using `/twitter`, `/instagram`, `/youtube` or `/stack-exchange`. The current browser history entry remembers search text and sorting through reloads and Back or Forward. A copied URL leaves those choices out. Previously shared links with query parameters still open the requested view.
- Stack Exchange questions, answers and comments load from the [Stack Exchange API](https://api.stackexchange.com/docs) with attribution and licensing. Visitors can expand longer posts in place. Copy the original wording during review for YouTube comments and as a backup when a provider is unavailable.
- Mark protected music during review to disable the player. The museum uses a still image where available. If the preview fails, the archived wording and original link remain available.
- The read-only fallback in `public/opening.json` contains only the curated opening set. Refresh with `node scripts/snapshot.mjs` after changing the seed snapshot. For a removal or correction to an opening item, update the snapshot and redeploy too. Community submissions are never included in the static snapshot.

## Staying within the free tier

Run `npm run usage` from the project directory while signed in to Wrangler. The command reads [Cloudflare analytics](https://developers.cloudflare.com/d1/observability/metrics-analytics/) for the whole account since midnight UTC. It reports Pages Functions and Worker requests, errors, D1 row reads and writes. The figures can lag. At 80% of a daily allowance it prints a warning and exits with status 2. A reporting error exits with status 1. This is an on-demand check. It uses no scheduled jobs or database writes. If you have multiple accounts, export `CLOUDFLARE_ACCOUNT_ID` in your shell.

- The [Pages Functions allowance](https://developers.cloudflare.com/pages/functions/pricing/) covers 100,000 requests per day shared with Workers. A feed cache hit still uses a Function request. Static assets and the read-only opening collection stay outside that budget.
- The [D1 allowance](https://developers.cloudflare.com/d1/platform/pricing/) covers 5 million rows read and 100,000 rows written daily. Index maintenance counts toward writes. Database triggers keep the total current without scanning every post.
- The first 20 pages per platform and sort, and the Hall of Fame, reuse public data for 45 seconds per Cloudflare data center. A Worker can reuse a public page for another two seconds. Daily picks and totals are cached for 12 seconds and keyed by UTC day. Public changes can take about a minute to appear elsewhere after moderation refreshes the local cache.
- Inspect `X-Feed-Cache` on a platform response for `HIT`, `MISS` or `BYPASS`. Sign-in state and personal votes are added after the shared lookup. The final response is private. Search, personal collections, profiles, review and individual finds go directly to D1.
- Embedded players more than 600 pixels beyond the viewport unload after one second. Scrolling back restores them at the reserved height. A video can restart when remounted.

## Tests

```sh
npm test
npx playwright install chromium
npm run test:flows
```

With `npm run dev` running, use `npm run test:traffic` to send two bursts of 500 simultaneous homepage feed reads over local connections. Add `-- --fresh` for one burst with new connections. The test only contacts the local server on port 8788. It measures API behavior separately from embeds and sign-in.

The flow test uses an isolated temporary database and local port 8796. It covers the browser, API, moderation, duplicate prevention, cutoff, voting, awards, reports and an unavailable backend. Run `node scripts/preview.mjs` with the local site running for desktop and phone captures.

## Cloudflare deployment

Every build checks `public/opening.json` against the curated migrations in memory. A mismatch stops the build. Review the seed changes before regenerating the snapshot with `node scripts/snapshot.mjs`. The `npm run deploy` command also runs the unit and handler tests before building.

Cloudflare Pages serves the site and D1 stores the archive. You can rename the Pages project independently of the database. The browser uses relative URLs throughout.

1. Choose a Pages project in your Cloudflare account. Set `PAGES_PROJECT` in your shell and set the top-level `name` in `wrangler.jsonc` to match. For a new name, create the Pages project once with `npx wrangler pages project create "$PAGES_PROJECT" --production-branch main`. Confirm the actual pages.dev hostname Cloudflare returns.
2. Provision a D1 database named `muhb-archive` or select your existing one. Verify the `DB` binding and replace `database_id` in `wrangler.jsonc` with your own database ID before applying remote migrations. Stay on the Workers Free plan. Review the [Pages Functions allowance](https://developers.cloudflare.com/pages/functions/pricing/) and [D1 limits](https://developers.cloudflare.com/d1/platform/limits/). Both share account capacity with other projects. The site has no paid fallback.
3. Set a fresh production secret with `npx wrangler pages secret put ADMIN_KEY --project-name "$PAGES_PROJECT"`. Use an independent random value and keep it in your password manager.
4. Configure the production `GOOGLE_CLIENT_ID` and authorized origin as described above. Run `npx wrangler pages secret put GOOGLE_CURATOR_EMAIL --project-name "$PAGES_PROJECT"` and enter the curator’s Gmail address privately.
5. Run `npm run db:remote` to apply the migrations, then `npm run deploy`. The deploy command requires an explicit project variable. Confirm the returned URL serves the homepage, `/api/finds`, and `/hall-of-fame`. Check the curator desk with the curator’s Google account and verify that a signed-out browser gets a 404.

## File guide and credits

- `src/` contains the UI, pixel trophies, local fonts and responsive styles. The fonts are bundled from Fontsource. The original pixel landscapes are in `artwork/`, generated for this project and compressed to WebP. The [announcement avatar](https://pbs.twimg.com/profile_images/804990434455887872/BG0Xh7Oa_400x400.jpg) is Sam Altman’s Twitter profile image.
- `shared/archive.ts` defines supported link forms, cutoff validation and trophy types.
- `functions/api/[[path]].ts` implements JSON endpoints and authenticated review. `migrations/` contains schema, constraints, vote triggers and the opening sources. The short [bobince excerpt](https://stackoverflow.com/a/1732454) is attributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- `public/_headers` defines browser policies and `public/_routes.json` keeps static assets out of the Functions quota. If the live API is unavailable, the opening collection can still be browsed with voting paused.
