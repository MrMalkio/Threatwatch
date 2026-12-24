# Event Schema

Each stored event uses this shape:

```json
{
  "id": "uuid",
  "timestamp": 1787500000000,
  "type": "dangerous-download",
  "severity": "high",
  "action": "cancelled",
  "profileId": "p-uuid",
  "sourceUrl": "https://protected.example",
  "targetUrl": "https://outside.example",
  "sourceLayer": "download-created",
  "decisionCandidate": false,
  "detail": "Download signal. Check the recorded action and Chrome downloads for the final state."
}
```

## Controlled fields

The service worker owns `severity`, allowed `action` values, and `detail`. Content scripts cannot supply arbitrary stored descriptions or severity.

Persisted HTTP and HTTPS URLs lose credentials, paths, queries, and fragments. Non-web URLs retain only their protocol. Malformed input becomes a fixed invalid marker.

## Event types

- `popup-blocked`
- `protocol-blocked`
- `clipboard-blocked`
- `dangerous-download`
- `external-navigation`
- `spawned-navigation`
- `clickfix-warning`
- `click-overlay`
- `escape-committed`
- `protection-error`

## Download actions

- `observed` records an attempt.
- `reported` marks an unverified page message. Page reports have separate deduplication and a cap of 40 retained records.
- `blocked` records an isolated click intervention.
- `paused` indicates Chrome reported a paused item.
- `cancelled` requires an interrupted item and Chrome reporting no existing file. This is a point-in-time observation.
- `uncertain` covers ambiguous ownership or an unconfirmed outcome. Check Chrome Downloads.
- `removed` is historical. The monitor no longer deletes files.

## Source layers

- `page-unverified`
- `content`
- `navigation`
- `download-created`
- `download-filename`
- `background`
- `migration`

## Learn marker

`decisionCandidate` is true for unexpected navigation records created under Learn mode. Download blocking is not weakened in Learn mode.
