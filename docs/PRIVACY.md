# Privacy

Threatwatch has no account system, server component, telemetry, advertising, analytics, remote code, or externally connectable API.

## Local data

Chrome local extension storage contains:

- protected site profiles
- global blocked domains
- local threat events
- runtime protection health
- one temporary legacy-state backup after migration

Chrome session storage contains a small per-tab navigation context used to compare a new target with the last committed protected page. Session entries are removed when tabs close and do not survive a browser restart.

## Event URL handling

Event URLs are sanitized by the service worker before persistence.

For HTTP and HTTPS URLs, Threatwatch removes:

- username
- password
- path
- query string
- fragment

For non-web URLs, Threatwatch stores only the protocol name. A malformed URL is stored as `[invalid-url]`. Raw malformed input is never used as a fallback.

## Retention

Threatwatch keeps up to 750 local events. The settings page can clear them at any time.

## Network activity

Threatwatch does not send its configuration or event data to any server. Normal browser requests made by the visited page remain subject to Chrome and the user's other browser controls.

## Offline pilot

A maximum of 128 navigation fingerprints, including possible competing ordinary tabs, live in worker memory for about 2.5 seconds. They are transient comparison aids. A worker restart clears them. Protected tab lineage in session storage keeps a profile ID, sanitized origin and timestamp. Ordinary tab URLs are not retained.

Manual reports require preview and consent to local storage. Up to 50 records include the exact host, type, category, optional private note, evidence tier, consent version, local time and random receipt ID. Notes can contain sensitive information even after filtering. Delete records from the popup. They are never scheduled for later delivery.

Optional counters are disabled by default. Up to 20 separately enabled hosts can record coarse foreground time, visits, document changes and media activity locally. A session-only tab marker stores hostname, document ID and last sample time. Counters remain until disabled or erased. An independent popup choice enables prompt cooldown history and dismissal counts. No system notification permission, remote identity, server-side deletion request or upload is involved. Erase all reports and counters removes this pilot data. Clear the separate local event log in options.
