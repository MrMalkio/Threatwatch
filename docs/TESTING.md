# Testing

## Automated checks

Run:

```bash
npm run check
```

The suite performs JavaScript syntax validation and Node tests covering:

- Normal, Strict, and Learn mode separation
- URL and domain sanitization
- profile deduplication and registered-script identity
- early MAIN-world download-guard registration
- risky filename and encoded-extension recognition
- DNR risky-URL rules
- DNR attachment-filename and MIME response rules
- browser danger and MIME classification
- blank popup, protocol, and risky `window.open()` interception
- download anchors and programmatic anchor clicks
- risky form submissions
- save picker and file-handle write interception
- ClickFix and overlay regression cases
- local blocked-download notice wiring
- download-manager creation and filename-determination fallback wiring
- watchlist search, filtering, sorting, bounded scrolling, and collapsed detail controls
- popup and settings theme consistency
- reduced-motion support
- remote asset prohibition
- documentation link and repository-map integrity

## Interface review checklist

Load the extension options page with at least 20 profiles and enough local events to exercise every display state.

- The watchlist remains compact when every profile is closed.
- The profile list scrolls inside its panel rather than growing without a limit.
- Search matches a profile label and its hostname.
- Strict, Learn, Normal, and Paused filters return the right profiles.
- Recent activity and event-count sorting use local event data.
- Opening one profile does not open every profile.
- Open-state preferences survive a settings refresh.
- Enabled switches can be changed without opening the profile.
- Allowlist controls and removal actions remain reachable from the expanded row.
- The layout stays usable at desktop, tablet, and narrow widths.
- Keyboard focus is visible.
- Pressing `/` outside a form focuses profile search.
- Reduced-motion mode stops the decorative watch sweep.
- The popup and options page use the same terminology and status colors.

## Chrome integration checklist

Node tests cannot prove browser event ordering. Before release, load the extension unpacked into Chrome 145 or newer and test a local fixture plus a disposable browser profile.

### Early page guard

- Click an `<a download>` link to a harmless text file.
- Call `.click()` on a script-created download anchor.
- Submit a form whose action ends in `.exe`.
- Call `window.open()` with `.exe`, `%2Eexe`, and `%252Eexe` targets.
- Invoke save and directory pickers.
- Attempt `FileSystemFileHandle.createWritable()` from an existing handle.

Expected result: native actions do not run, no download shelf item completes, and a Threatwatch notice appears.

### Network layer

Use a local server with endpoints that return:

- `Content-Disposition: attachment`
- `Content-Disposition: inline; filename="payload.exe"`
- `Content-Type: application/x-msdownload`
- a risky URL with no disposition header
- a redirect from a harmless URL to a risky URL

Expected result: the request is blocked before a completed download is created.

### Download-manager fallback

Use a harmless endpoint with an opaque URL and a response that Chrome treats as a download but that does not match the early rules.

Expected result: check actual item state and file existence. Ambiguous ownership must leave unrelated downloads alone. Record any protected file completion as a failed acceptance check.

### Source ancestry

Open a new tab from a protected fixture and start a download from the child immediately.

Expected result: the child is closed under Strict or Learn, the protected source context remains available long enough to cancel the download, and the event identifies the protected profile.

## Release gate

- `npm run check` passes.
- Chrome reports no manifest or service-worker errors.
- Threatwatch health reads `healthy`.
- A 20-profile watchlist remains quick to search and edit.
- Synthetic local video playback works on the protected fixture.
- No test download reaches completion.
- Normal mode permits downloads and does not install Strict-only guards.

## Reproduce the offline checks

Run `npm run check` for the dependency-free checks. For the optional popup simulation install jsdom separately with `npm install --prefix /tmp/tw-ui --ignore-scripts jsdom@26.1.0`, then run `NODE_PATH=/tmp/tw-ui/node_modules node tools/popup-smoke.mjs`. It exercises the popup DOM, background router and local storage mocks. It does not run Chromium.

Run `node tools/fixtures.mjs` from the repository root. Use a disposable sandboxed Chromium 145+ profile. Visit http://watch.localhost:8787/ and add only watch.localhost in Strict. Reload twice for the local service worker. Test the muted canvas video, plain copy, history, popup, redirect, iframe and cached text controls. Compare the top-level player.localhost control on the same port. Inspect nested and sandboxed behavior before and after worker suspension. Check browser-owned prompts without approving device access. Compare Strict, Normal and paused on fresh documents. Verify event layer and timing against browser records, download state and a disposable download directory. Record any missing or extra intervention. No live streaming site or external service is needed.

### Sandboxed browser smoke test

For an isolated cloud runner with Node 22, install Playwright 1.59.1 in a temporary prefix with npm and run its CLI with `install chromium --no-shell`. Set NODE_PATH to that prefix's node_modules and run `node tools/browser-smoke.mjs`. The PR review workflow restricts this check to one synchronization event on a public repository with a standard GitHub-hosted runner. Do not disable sandboxing or relax browser policy on failure.

The test uses a disposable profile, runtime files copied into temporary storage and a loopback-only HTTP server. Reserved example hosts resolve to the fixture within that browser process. The popup document opens in an inactive extension tab to preserve the selected site. This covers the actual form and worker, excluding toolbar positioning and popup focus behavior. Download coverage is limited to text links. Redirect chains, worker-generated responses, late download attribution, frame timing, permission prompts, media and restart testing remain separate acceptance checks.
