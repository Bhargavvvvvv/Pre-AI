# Museum security operations

This guide is for the operator. Curator access alone does not grant database access. Use a private support record for account and recovery work. Keep secrets, support correspondence, database exports and audit reports out of the repository.

## Sign-in and release checks

The two Google web clients were checked against the museum configuration on 24 December 2026. Neither had a redirect URI. The public Google button used the production client.

| Client | Authorized JavaScript origins |
| --- | --- |
| Museum web · Humans Did This | `https://humansdidthis.pages.dev` |
| Museum web · Local development | `http://localhost`, `http://localhost:8788` |

1. On a domain or client change, compare the deployed public client ID with the intended web client in [Google Auth Platform](https://console.cloud.google.com/auth/clients). Check every origin against a domain under operator control. Use [Google's setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Keep preview URLs and localhost out of the production client. The app does not use a client secret.
2. Check the production D1 binding and applied migrations. Keep previews on a separate test database and separate credentials or disable preview deployments. Verify the Pages project before deploying. Consult [Cloudflare's header rules](https://developers.cloudflare.com/pages/configuration/headers/) when checking static assets and Function responses separately.
3. Before release, run `npm test` and `npm run test:flows`. Use the disposable local database and simulated identities. Verify guest browsing, curator-only review, simultaneous votes, expiry, logout, screening and cache separation. Repeat after changing any of these controls.
4. For permanent curator revocation, disable the old address, revoke all affected sessions and verify that the previous identity cannot review. Changing the setting alone suspends rights while it differs. Re-enabling an address does not transfer its existing identity binding. Handle an intentional ownership transfer separately under operator approval.
5. For metadata, the server limits each provider response to 256 KiB for JSON or 2 MiB for HTML, with a 3.5-second fetch timeout. A YouTube lookup can use one request of each kind. An oversized response requires manual verification. Review the original in the curator desk. Never use a partial response to approve a find.

## Account deletion

This is an operator procedure for a confirmed support request. It does not run when a collector signs out.

1. **Verify ownership and scope.** Use the support contact described in the privacy policy. Ask the collector to prove control of the signed-in profile, for example by setting a fresh, random, non-sensitive alias agreed in the private support exchange. Check the same stable collector ID before and after the change. A public name or claimed email alone is insufficient. Never request cookies, Google credentials or verification codes. Confirm whether the request also covers posted originals or attribution.
2. **Prepare the change.** Confirm the environment and select the single collector by ID. Stop for the museum seed account, an ambiguous identity or a curator binding. A curator needs an approved succession or revocation decision first. Inventory sessions, nominations, votes, reports and references. Review which moderation records and public posts must remain and explain that decision to the requester. Record the approved scope and time in a restricted recovery log outside D1. Retain the minimum lookup information needed through the recovery window.
3. **Apply the approved decision atomically.** Use a reviewed, parameterized D1 batch with the verified ID and expected identity. Pause account writes during the operation. Remove the collector's sessions, votes and submitted reports. Let the vote triggers maintain totals. Remove unnecessary identifying text from moderation records. Resolve pending work and remove any approved takedowns. For retained finds, preserve original creator credit and move the collector reference to a non-login, anonymous attribution record. Do not assign someone else's work to a real collector. For records being purged, handle dependent reports and seconds first. Once references are resolved, remove the collector row, including its Google subject and alias. Roll back on unexpected counts or references.
4. **Verify and close.** Check foreign keys, vote totals, session absence, collector removal and the approved public attribution. Reconcile cached listings and previously published snapshots. A later sign-in may create a new account with no old permissions or ownership. Record the completion time and minimal recovery instructions. Explain remaining moderation data and the backup window to the requester. Remove temporary identity evidence when no longer needed.

If ownership cannot be established or a restore could undo a deletion, keep the request open for operator review. Do not improvise a database change.

## D1 backup and recovery

1. **Rehearse on disposable data.** Create dummy collectors, published and pending posts, reports, sessions and votes. Record a recovery point, simulate a deletion and a takedown, then restore in an isolated environment. Verify the reconciliation checklist below before using a recovery procedure on production.
2. **Pick the recovery point.** Confirm the account, database ID, incident time in UTC and last known good bookmark. Check the actual recovery window in [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/). Preserve a rollback point and an access-controlled record of subsequent decisions. Do not rely on the database being restored as the only copy of those decisions.
3. **Isolate the service.** Obtain operator approval for the specific point and expected loss of later writes. Suspend reads and writes, including sign-in and background work, and isolate preview bindings. Keep the site unavailable if an old public snapshot could republish removed content. Wait for in-flight work to finish.
4. **Restore and reconcile privately.** Use the chosen bookmark with the official D1 recovery controls. Confirm schema compatibility with the deployed release. Invalidate all restored sessions and pending challenges before reopening. Reapply later deletion requests, curator revocations, moderation actions and removals from the independent log. Restore only approved later contributions. Never bring back deleted identity links or superseded privileges.
5. **Validate before reopening.** Check foreign keys, the published total, one vote per collector and find, and stored totals against vote rows. Confirm removed posts stay absent from public feeds, search, profiles and the Hall of Fame. Regenerate the fallback from corrected migrations when seeded finds changed. Ensure previous edge and application cache entries have expired or been invalidated. Validate access with test identities in isolation.
6. **Resume deliberately.** Reopen only after the checks pass. Record the recovery time, selected bookmark, reconciliation outcome and operator approval. Monitor errors and delayed nominations. If checks fail, keep access suspended and repeat reconciliation after any rollback. Restrict backups and expire temporary copies according to the approved retention schedule.
