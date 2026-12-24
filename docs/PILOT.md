# Offline pilot and acceptance record

This branch is for review. No site has been certified. The two built-in Strict profiles are local policy defaults. The initial global block list is empty. No live report submission, public ranking, identity issuance, domain discovery or feed refresh exists. No new Chrome permission is requested.

## Review by issue

| Issue | Available here | Before public beta |
| --- | --- | --- |
| #6 | Offline reporting and isolated evaluation modules | Complete each gate below, then review the epic with maintainers |
| #7 | Exact-host snapshot v1 with independent availability, experience, risk and confidence | Validate calibration, add typed public schema, dated alias claims and state-specific copy |
| #8 | Popup forms, anonymous local receipts, preview, consent, delete, duplicate suppression and queue cap | Accessibility testing, translation, private intake approval and end-to-end deletion |
| #9 | Focus and media counters, local thresholds and feedback cooldown | Calibrate on authorized sessions, verify evidence independently and enforce server limits after resets |
| #10 | Default-off site counters, separate prompt choice, revoke and clear | Versioned upload consent, review of retention and deletion, privacy and store approval |
| #11 | Opt-in post-close popup card with local caps, dismissals and disable toggle | Validate focus, closure and restart timing. System notifications and alarms deferred pending separate permission review |
| #12 | Recent event layer, time, severity, origins, false-positive form and one-element overlay retry with undo | Validate expiry, accessibility and rollback in browser. Exact navigation grants and risky-action retries remain unavailable. Existing watchlist grants include subdomains and require confirmation |
| #13 | In-memory synthetic review, reasoned decisions, reversals, revocation and signed advisory tests | Private authenticated service, abuse controls, database, deletion, audit access, reviewer console and incident exercise |
| #14 | Advisory validator and separate candidate filter | Persistent revision floor, offline key custody, rotation exercise, state UI and independent review before integration |
| #15 | Cluster caps and provisional credibility weights using synthetic identities | Privacy review of pseudonymous enrollment, rotation, rate controls, appeals and evidence validation. No identity vendor selected |
| #16 | Zero external spend and disabled network features | Name owners, price measured loads and approve per-feature caps |
| #17 | Exact-host scope, claims limits and dispute procedure below | Counsel and Web Store review of final disclosures, support, UGC and permissions |
| #18 | Reproducible unsigned package, existing contribution/security guides and local test matrix | App ownership, conduct and support process, templates, release signatures, version, listing, screenshots, rollback rehearsal and separate launch approval |

## Profile review workflow

1. Keep each exact ASCII hostname private. Normalize IDN to ASCII, preserve www and reject IPs and public or private suffixes. Local watchlist profiles and manually blocked domains still cover descendants. New profile overlaps are rejected. Review older overlapping flags individually.
2. Use pilot/vetting.js with an evidence reference to a private dated source, observed and retest times in milliseconds, role, ownership, availability, risk, review state and proposed mode. Keep historical leads on hold. A landing page says nothing about playback. A transport failure says nothing about abuse.
3. A reviewer checks independence of the two evidence references, ownership, current dates, shared hosting and authorization. A second reviewer rechecks exact scope, false positives, expiry and rollback. No live visits or automatic expansion to aliases. The validator only routes records for human review.
4. Compare manifest version, permissions, registered guards, rule coverage, local override behavior and bundled suffix data with the previous release. Reject changes that introduce unreviewed permissions, remote code, broad shared-host blocks or weaker settings. Retest within 30 days and withdraw stale claims.

## Data contract and moderation

Only the offline forms accept notes. No free text, raw events, logs, paths, titles, credentials or screenshots should be copied to public issues. Review fixtures use independent synthetic data. The private prototype groups duplicates by actor, host, kind and category. Every report starts pending. Only independently reviewed signals enter the simulation. Actor eligibility and cluster membership are fixture assumptions. There is no proof of uniqueness. Revoke contributions on deletion and preserve only a reason-coded decision record. Disputes suspend scoring pending a second reviewer. Route urgent harm or takedown claims privately, verify authority, remove sensitive content, document reasons and provide independent appeal. Never accept payment for priority, ratings or suppression.

In pilot/review.js each axis keeps one latest approved observation per cluster. Availability uses +1 or −1 and experience uses +1, 0 or −1. Risk uses severity 1 through 3, with a mean of 2 or above classified high. Each observation weighs 0.25 for new and 1 for established fixtures, halves every 30 days and expires at 90 days. Total weight of 3 indicates corroboration. Return sample count and last observation per axis. Sparse or missing evidence cannot establish safety. No publication or automatic rule change follows a score.

Future private intake requires a separate approval, per-record transmission preview and consent, rate and size limits, idempotent receipts, revocation, authenticated moderator roles, suppression of coordinated campaigns and tested retention. Proposed ceilings are seven days for abuse logs, 30 days for private submissions and 90 days for deidentified aggregates, subject to review. If approved, only a server-side GitHub App with Issues write on a selected repository may create manually approved, sanitized summaries. Never place access tokens or signing material in the extension. Do not post private vulnerabilities publicly.

The advisory test signs exact canonical UTF-8 bytes in fixed property order. Reject extra fields, permissive modes, stale revisions and signatures outside the pinned key map. On suspected compromise stop distribution, withdraw the key, rotate via independently reviewed release, preserve the revision floor, and issue a corrected higher revision. Keep local protection active throughout.

## Cost and launch gates

| Owner role | Measure | Cache or retention | Shutdown |
| --- | --- | --- | --- |
| Platform | Lookup requests and feed bytes | Exact host, at most signed expiry | Disable fetch |
| Trust and safety | Submissions and moderator minutes | Dedupe before review, bounded retention | Pause intake, preserve deletion access |
| Operations | Storage GB-days, backup and support hours | Approved retention only | Stop optional storage and new enrollments |

The proposed external budget is zero until approved. Free local protection and basic warnings remain independent of paid status. Future paid options could cover sync, team management and exports. None are enabled. Do not publish site lists, replacements, outbound streaming links or claims of verified safety. Review the current store policies, update hosted disclosures for the candidate build and obtain legal approval before distribution.

Build twice from a reviewed clean commit with python3 tools/package.py followed by a new output path on each run. Compare SHA-256, inspect the archive and test the unpacked contents. Only manifest, license and runtime files belong in the unsigned archive. Keep staging, capped beta and stable channels separate. Record commit, version, hashes and signers. If a release regresses, pause rollout and repackage the last reviewed source with a higher version after checking storage compatibility. Do not silently reset user settings.

## Offline preset catalog v1

Open Watchlist → Protection presets to see the bundled settings and their source. The two original Strict defaults have no verification date. The label refers to protection policy review. No entry certifies site safety. The catalog has no outbound links or remote data source.

Clean installs still use the separately defined defaults. Startup always prefers an existing or migrated configuration, including an empty watchlist. Updating the catalog never adds a profile, reactivates a paused profile or overwrites a custom policy. Add creates one local copy after the worker rechecks version and domain overlap. Removed entries may be deliberately added again. Retired presets cannot be added. Future additions require the profile review workflow above and separate approval for any change to clean-install defaults.
