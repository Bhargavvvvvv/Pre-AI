# Threat model for the Museum of Unsupervised Human Brains
<!-- threat-model-format: 1 -->

Draft for owner review. Keep the IDs stable when updating these assumptions. Revisit this file when changing authentication, moderation, providers, stored data or hosting.

## System

One public museum runs on Cloudflare Pages. React renders the archive, Pages Functions handle private actions, and D1 stores the authoritative records. The browser can fall back to a read-only snapshot of curated public posts. Google supplies identity assertions. Social platforms supply metadata and embeds. Local scripts and tests do not ship as public endpoints.

## Principals

- P1 Visitors choose public queries, filters and original links. They may browse without authentication.
- P2 Google-authenticated collectors control their alias, nominations, votes and reports. They can view their own unpublished records.
- P3 The configured curator can moderate, correct attribution, resolve reports and award trophies.
- P4 Google asserts identity. Social providers supply external content. Only Google has an identity role.
- P5 The operator controls Cloudflare, Google configuration, releases, database recovery and support requests. Keep operator access separate from curator access.

## Assets

- A1 Google identity links, sign-in challenges, session credentials and curator bindings.
- A2 Private nominations, rejection reasons, reports, moderation evidence and rate-limit identifiers.
- A3 Published originals, attribution, cutoff decisions, votes and awards.
- A4 Visitor privacy, browser integrity, service availability and free-tier capacity.

## Wanted

- W1 Verify the distinction between public, collector and curator actions across S1 and S2.
- W2 Preserve vote uniqueness and moderation decisions during retries and concurrent work in S2 and S3.
- W3 Keep external data bounded and separate from credentials and executable application code in S3 and S4.
- W4 Keep private data out of public pages, cached responses and the shipped fallback in S2, S4 and S5.

## Not wanted

- N1 A nomination entering the private review queue with uncertain metadata is expected. The curator decides publication. See [curation](docs/guide.md#curation).
- N2 One person may control multiple Google accounts. Votes are limited by account. The museum does not establish a person's real-world identity. See [the guide](docs/guide.md#curation).

## Validation

- V1 Cite the principal, protected resource, expected behavior, observed result and source location. Identify deployment assumptions separately.
- V2 Run `npm test` with dummy data. Run `npm run test:flows` in a disposable development environment with its own local D1 database and test credentials. Keep production, external users and real votes out of tests.

## Surfaces

### S1 Sign-in and session access

- paths: `server/auth.ts`, `src/GoogleSignIn.tsx`, `functions/review/**`, `functions/api/**`
- reached by: P1, P2, P3, P4
- input: Google assertions, sign-in challenges, session cookies and request origins
- invariants:
  - I1 The server verifies the configured audience, issuer, algorithm, token time and single-use challenge before linking a Google subject. See `verifyGoogle` and `authenticate`.
  - I2 The server checks session expiry and the current curator configuration against the bound collector. Public aliases confer no authority. See `getMember` and both Pages handlers.
  - I3 Logout ends the presented session on the server. HTTPS cookies are host-only, Secure, HttpOnly and SameSite=Lax.
- sinks: session issuance, collector creation and access to the curator desk

### S2 API, database and shared caches

- paths: `functions/api/**`, `server/feed.ts`, `server/edge.ts`, `migrations/**`
- reached by: P1, P2, P3
- input: query parameters, JSON forms, account identity and moderation decisions
- invariants:
  - I4 POST actions require the same origin and JSON. Form bodies have an 8 KiB limit. Bind user data as SQL values.
  - I5 Only published posts enter public feeds. Personal votes are added after public cache retrieval. Private responses use no-store.
  - I6 One collector can second another collector's published find once. The D1 primary key and triggers maintain vote counts. Only the curator can grant an award.
- sinks: D1 changes, review queues, account-specific responses and shared feed data

### S3 Submission and provider checks

- paths: `shared/archive.ts`, `shared/body.ts`, `server/metadata.ts`, `server/screening.ts`
- reached by: P2, P3, P4
- input: original links and remote provider responses
- invariants:
  - I7 Derive destinations from supported identifiers. Do not follow provider redirects or send visitor cookies. Bound each metadata lookup by time and actual bytes read.
  - I8 Only the matching pending attempt may update screening. Incomplete provider data requires verification. A confirmed late date may reject a post. Screening cannot publish a post.
- sinks: provider requests, moderation notes and submission status

### S4 Browser and embeds

- paths: `src/**`, `public/_headers`, `public/_routes.json`, `index.html`
- reached by: P1, P2, P3, P4
- input: post text, provider links, frame messages and browser navigation
- invariants:
  - I9 Render provider text through React. Sandbox supported embeds and check message origin and source window before resizing.
  - I10 Private views must not fall back to a public snapshot. Clear private state on logout.
- sinks: DOM, iframe navigation, public and private browser state

### S5 Operations and releases

- paths: `scripts/**`, `wrangler.jsonc`, `public/opening.json`
- reached by: P5
- input: deployments, secrets, migrations, public fixtures and restored data
- invariants:
  - I11 The public fallback includes only approved fields from published museum seeds. Verify it against migrations before deployment.
  - I12 Keep credentials out of source, logs and public assets. Restore service only after reconciling account deletions, revocations and content removals.
- sinks: public builds, database bindings and restored records

## Global invariants

- G1 Published originals predate 2022-11-30T19:38:38.421Z. The shared date validator, review handler and database publication constraint enforce the cutoff.
- G2 Only the backend authorizes private actions. Browser controls are presentation.
- G3 Assume the operator maintains trusted Google origins, the intended D1 binding and isolation between environments. Verify these using [security operations](docs/security-operations.md) for each deployment change.
