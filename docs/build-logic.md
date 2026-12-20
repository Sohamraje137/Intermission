# Intermission build logic

Intermission is a local-only Safari web extension for macOS. It does not block
ads, remove ads, click buttons, or seek. Playback speed changes only when the
experimental fast-forward toggle is explicitly enabled. It infers when
an ad break is playing from the streaming player's own page UI, mutes the tab
and video element, keeps the player from pausing only because the Safari tab
is hidden, then restores sound when the show resumes.

Supported sites:

- Hulu
- Disney+
- Peacock
- Max / HBO Max
- Netflix
- Prime Video on `primevideo.com` and Amazon Video paths on `amazon.com`

YouTube code is retained in the repo for reference only. It is marked
disabled, is not listed in `manifest.json`, has no host permission, returns
immediately if loaded, and is excluded from the Safari package.

## 1. Security rules first

Build the extension around a small permission and data budget:

- Manifest V3.
- Permissions only: `tabs`, `storage`, `commands`.
- Host permissions only for the supported streaming sites above.
- No `debugger`, `scripting`, `webRequest`, cookies, history, downloads,
  native messaging, externally connectable pages, or web-accessible resources.
- No external APIs, analytics, trackers, remote configuration, remote code,
  dependencies, or build-time code generation for runtime files.
- Content Security Policy for extension pages:
  `script-src 'self'; object-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'`.
- Page DOM input may affect mute state only. It must not trigger navigation,
  downloads, clicks, data access, or storage of page text, URLs, titles, video
  sources, diagnostics, or clipboard data.
- A security gate scans runtime files and fails if network APIs, dynamic code,
  script/frame injection, cookie/page-storage access, external messaging,
  native messaging, debugger use, clipboard access, or high-risk extension
  APIs return.

The one deliberate exception to isolated content scripts is the background
playback guard. It runs in the page main world because visibility and focus
signals belong to the page. It has no extension APIs, makes no network calls,
reads no page data, and only neutralizes visibility/focus pause signals.

## 2. File layout

```text
manifest.json
background.js
content/
  visibilityGuard.js   main-world document_start guard
  common.js            settings, messaging, local video mute fallback
  adHeuristics.js      shared scoring detector and state machine
  hulu.js              per-site detector config
  disneyplus.js
  peacock.js
  hbomax.js
  netflix.js
  primevideo.js
  youtube.js           disabled reference only, not packaged
popup/
  popup.html
  popup.css
  popup.js
docs/
  privacy.html
  safari-macos-local.md
  build-logic.md
scripts/
  security-check.mjs
  package-safari-macos.sh
tests/
  security.test.mjs
```

## 3. Manifest logic

`manifest.json` declares:

- name, version, description, homepage, icons
- permissions: `tabs`, `storage`, `commands`
- host permissions for supported sites only
- background service worker: `background.js`
- popup: `popup/popup.html`
- keyboard command: Command+Shift+M on Mac for manual mute toggle
- one main-world content script:
  - `content/visibilityGuard.js`
  - matches all supported hosts
  - `all_frames: true`
  - `run_at: "document_start"`
  - `world: "MAIN"`
- one isolated content-script bundle per site:
  - `content/common.js`
  - `content/adHeuristics.js`
  - one per-site file such as `content/netflix.js`
  - `all_frames: true`
  - `run_at: "document_idle"`

All frames matter because some players render inside iframes or open shadow
roots. Document start matters for the visibility guard because it must install
before player code registers pause handlers. Document idle is enough for ad
detection because the detector keeps observing DOM changes after load.

## 4. Background playback guard

Problem: many players pause ads when Safari reports the tab as hidden or the
window as unfocused. That makes muted ads wait until the user returns.

`content/visibilityGuard.js` runs in the page main world at document start on
supported sites only. It:

- sets `document.hidden` to `false`
- sets `document.visibilityState` to `"visible"`
- sets WebKit-prefixed equivalents
- makes `document.hasFocus()` return `true`
- blocks page registration of `visibilitychange` and
  `webkitvisibilitychange` handlers on `document` and `window`
- blocks window-level `blur` and `focusout` handlers
- adds capture listeners to stop inline or otherwise-registered visibility
  and window-focus events

It deliberately does not block normal element blur inside page controls, does
not block `pagehide`, does not click, seek, change speed, read page data, or
call the network.

Limit: if a player uses another signal, such as animation-frame starvation,
intersection observers, server-side ad timing, or Safari media suspension, the
guard may not be enough. That needs live testing per service.

## 5. Shared content-script logic

`content/common.js` is loaded before the detector in the isolated world. It:

- uses `browser` or `chrome` extension APIs
- loads local settings: enabled sites and debug flag
- listens for setting changes
- sanitizes ad-state detail to score, initial flag, and short reason only
- sends `AD_STATE` messages to the background script
- provides debug logging with signal types and scores only
- implements the local video mute fallback

Local video mute fallback:

- find `video` elements in the document and open shadow roots
- remember each video element's prior muted state in a `WeakMap`
- during an ad, set `video.muted = true`
- reapply every 500 ms while the ad is active because players may swap or
  unmute the element
- when the ad ends, restore only elements Intermission muted
- release local mute on `pagehide`

This matters because Safari tab muting may be limited or inconsistent, while
muting the media element is direct and local.

## 6. Ad detection logic

`content/adHeuristics.js` contains the shared detector. Each per-site file
calls:

```js
window.IntermissionHeuristics.start(siteKey, config)
```

Config fields:

- `selectors`: curated site-specific CSS selectors
- `textPatterns`: extra ad-label text patterns
- `iframeHints`: ad-tech iframe host substrings already present in the page
- `excludeSelectors`: page chrome or promo areas to ignore
- `onThreshold`: score needed to enter ad state, default `2`
- `offDelayMs`: delay before leaving ad state, default `2000`
- `pollMs`: periodic rescan interval, default `1000`
- `maxAdMs`: stuck-signal failsafe, default 8 minutes
- `minScanGapMs`: mutation scan coalescing gap, default `400`

### Signal scoring

Each scan computes a score:

1. **Curated selector signal, usually weight 2**  
   Visible element matching a site-specific selector. Some selectors require
   visible text because timer nodes remain in the DOM while empty outside ads.

2. **Visible ad-label text, weight 2**  
   Short visible text such as `Ad`, `Advertisement`, `Ad 1 of 3`,
   `Ad · 0:15`, `Ad break`, or resume-after-ads copy.

3. **Class/test-id token signal, weight 1 or 2**  
   Class, `data-testid`, `data-automationid`, `data-uia`, or `aria-label`
   values that look like ad UI, such as `ad-countdown` or `playerAdTimer`.
   Explicit ad test-id segments score 2. Weaker token matches score 1.

4. **Large ad-tech iframe signal, weight 1**  
   A large visible iframe whose existing `src` contains a known ad-tech host
   hint. The code only reads the attribute already in the DOM. It does not call
   that host. Small tracker iframes are ignored.

Score `>= 2` means ad active. A single weak signal does not mute.

### False-positive controls

- Only visible elements count.
- Footer, nav, contentinfo, and navigation regions are ignored.
- Links are ignored for token signals.
- Per-site exclusions ignore home rows, promo tiles, billboards, collections,
  timeline ad-break markers, and similar page chrome.
- Text scanning only considers short text nodes and short parent labels.
- Token matching uses word boundaries and camelCase rules so words like
  `download` or `load-indicator` do not count as ads.
- Debug logs contain signal types and scores only, never page text or URLs.

### Scan triggers

- Initial scan after settings load.
- `MutationObserver` on DOM changes, coalesced to at most one scan per
  400 ms.
- Poll every 1 second as a backup for players that change state without useful
  mutations.
- Settings changes re-evaluate immediately. Disabling a site mid-ad releases
  the mute.

### State machine

States are effectively:

```text
show -> ad -> show
```

Rules:

- Enter ad state immediately when score reaches threshold.
- Leave ad state only after score stays below threshold for 2 seconds. This
  prevents rapid mute/unmute flapping between ads in a pod.
- If ad state lasts 8 minutes, treat the signal as stuck, unmute, and suppress
  re-entry until the signal clears once.
- Top frame reports initial state so the popup knows the supported site.
  Subframes stay silent until they see an ad, so an empty iframe cannot
  overwrite the top frame.
- Every transition calls local video mute/unmute and reports state to the
  background script.

## 7. Per-site detector configs

Per-site files stay tiny. They only pass selectors, exclusions, and iframe
hints into the shared detector.

Examples:

- Hulu: ad playhead, ad bar, ad player, ad overlay automation id; excludes
  home/navigation/footer/collections/tiles/timeline markers.
- Disney+: ad badge, ad countdown, ad test-id prefixes/suffixes, ad aria
  labels.
- Peacock: ad test-id prefixes/suffixes; countdown only as a weak signal with
  visible text, so countdown alone does not mute.
- Max / HBO Max: same explicit ad badge/countdown/test-id/aria-label pattern
  as Disney+, with FreeWheel iframe hint.
- Netflix: `ads-info-container`, visible-text `ads-info-text`, visible-text
  `ads-info-time`; excludes billboard and browse rows.
- Prime Video: visible-text ad timer elements and weaker ad overlay text;
  Amazon access is restricted to Prime Video paths.

These selectors are the maintenance surface. Streaming players change markup,
so a detector can be correct in code and still need live calibration after a
player update.

## 8. Background script logic

`background.js` is the trust boundary between page-influenced content scripts
and extension APIs.

It:

- initializes enabled-site settings and migrates old Max settings
- drops unsupported site keys
- accepts `AD_STATE` only from a real tab sender
- validates site key against an allowlist
- validates sender URL host matches the claimed site
- for Amazon Prime Video, validates the path is under `/gp/video/` or
  `/Amazon-Video/`
- requires `isAd` to be boolean
- sanitizes detail before storing or logging
- accepts manual mute and tab-state requests only from extension pages
- serializes storage and mute updates to avoid race conditions
- stores per-tab state in session storage, falling back to local storage if
  session storage is unavailable
- stores a short local log with site, ad state, and timestamp only
- mutes the tab through `tabs.update` when available
- preserves manual user mute
- only unmutes tabs Intermission muted
- clears state when tabs close or navigate away from supported sites

Result: a malicious or compromised streaming page can at most spoof ad-looking
DOM signals to affect mute state. It does not get extension API access,
navigation, downloads, clicks, or data exfiltration through Intermission.

## 9. Popup logic

The popup:

- shows current tab status: unsupported, playing with sound on, or ad break
  muted
- offers manual mute/unmute for the active tab
- lets the user enable or disable each supported site
- has a debug logging toggle
- shows recent local activity
- renders page-influenced values with `textContent`, not HTML
- removes legacy or unsupported enabled-site keys when saving settings

## 10. Packaging for Safari on Mac

Build a clean local package:

```sh
sh scripts/package-safari-macos.sh
```

The script:

- runs the security gate and tests if Node is available
- creates `dist/intermission-safari-extension/`
- copies only runtime files: manifest, background, content detectors, guard,
  popup, icons, privacy page
- excludes disabled YouTube code, tests, and build scripts
- creates `dist/intermission-safari-extension.zip` with `manifest.json` at the
  zip root

Load it in Safari with Settings > Developer > Add Temporary Extension.
Temporary extensions expire after 24 hours or when Safari quits.

For a persistent local app build on a Mac with Xcode:

```sh
sh scripts/package-safari-macos.sh --xcode
```

That runs Apple's Safari web extension packager in macOS-only Swift mode,
copies resources into the generated project, and uses bundle identifier
`com.sohampatil.intermission`. Review the generated native wrapper before
distribution: no extra entitlements, no network code, no third-party
dependencies.

## 11. Testing logic

Minimum checks:

```sh
node scripts/security-check.mjs
node --test tests/*.test.mjs
sh scripts/package-safari-macos.sh
```

Tests verify:

- manifest permissions and intended sites
- no YouTube host permission or manifest entry
- disabled YouTube file remains marked off and inert
- background has no debugger code
- heuristics has no diagnostic snapshot code
- popup has no clipboard code
- detector files exist for every supported service
- background playback guard is main-world, document-start, all-frames, and
  limited to supported hosts
- security gate passes

Live testing still matters. For each service, verify:

1. Popup detects the supported site.
2. Show audio stays on before ads.
3. Ad break mutes quickly.
4. Switching Safari tabs does not pause the ad.
5. Sound returns after the ad pod.
6. Manual mute is preserved.
7. Disabling the site in the popup releases mute.

## 12. Can ads be fast-forwarded?

Short answer: sometimes technically, but it is a different and riskier feature
than muting. Intermission currently does not do it.

Possible approaches:

1. **Increase `video.playbackRate` during ads**  
   A content script can find the video element and set playback rate higher,
   then restore it after the ad. This is the least invasive fast-forward idea.
   Limits: players may reset playback rate, clamp it, pause, desync audio/video,
   break DRM/ad measurement, or treat it as ad circumvention. It also needs
   careful restore logic so the show does not stay sped up.

2. **Seek toward the end of the ad**  
   Setting `video.currentTime` near duration may work only when the ad is a
   separate media element with seekable duration. Many services use server-side
   ad insertion, stitched manifests, DRM, or player state machines that ignore
   or revert seeks. A bad seek can skip show content, restart the ad, freeze
   playback, or corrupt resume position.

3. **Click a skip button when the player offers one**  
   This is closest to normal user behavior, but synthetic clicks may be ignored
   unless trusted. The old YouTube flow used the `debugger` permission for
   trusted input. That permission was removed for security and should not come
   back for this extension.

4. **Block or rewrite ad requests/manifests**  
   That is ad blocking, not ad muting. It needs broader permissions, breaks
   the local-only security model, and is much more likely to break playback or
   violate service terms.

Implemented experiment: the popup Advanced section has **Fast-forward ads
(experimental)**, default off. When enabled, `content/common.js` sets detected
ad video elements to 4x, reapplies every 250 ms while the ad state is active,
and restores the prior playback rate on ad end, site disable, setting disable,
page hide, and failsafe timeout. It does not seek, click, use debugger
permission, block requests, or rewrite manifests. Live behavior still depends
on each player: some may clamp or reset playback rate.
