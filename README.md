# Intermission

Intermission is a local-only browser extension that mutes streaming ad breaks and restores sound when the show resumes. It does not block ads, skip ads, or click buttons. An experimental fast-forward toggle is off by default.

Supported sites:

- Hulu
- Disney+
- Peacock
- Max / HBO Max
- Netflix
- Prime Video on primevideo.com and Amazon Video paths on amazon.com

## Security model

This fork is intentionally small and auditable:

- No external APIs, analytics, trackers, remote configuration, or remote code.
- No network APIs in runtime code. The security check fails if common network or dynamic-code APIs are introduced.
- No `debugger`, cookies, history, downloads, webRequest, native messaging, or externally connectable pages in the loaded extension. Disabled YouTube reference code is not loaded.
- Content scripts read local player DOM signals only: ad labels, countdowns, classes, test IDs, aria labels, shadow-root player elements, and ad-tech iframe host strings already present in the page.
- DOM input can affect mute state only. It cannot trigger navigation, downloads, clicks, or data access.
- Background messages are validated by site, sender tab, and message shape. Manual mute and tab-state requests are accepted only from extension pages.
- Settings and a short mute/unmute log stay in local extension storage. Page text, URLs, titles, video sources, and diagnostics are not stored.
- Zero runtime dependencies and no build step for the web extension code.

Run the checks with Node:

```sh
node scripts/security-check.mjs
node --test tests/*.test.mjs
```

## How detection works

Each site has a small detector config in `content/`. The shared detector in `content/adHeuristics.js` scores curated selectors, visible ad-label text, class/test-id tokens, and large ad-tech iframes. A failsafe releases the mute if a signal gets stuck, and the popup can disable any site or manually toggle the tab.

Muting uses the browser tab mute API when available and also mutes video elements in the frame as a Safari fallback. Only elements muted by Intermission are restored.

An opt-in experimental toggle can set detected ad video playback to 4x and restores the prior rate when the ad ends. A small main-world guard runs at document start on supported sites so players do not pause ads just because the Safari tab is hidden or unfocused. It only neutralizes visibility and window-focus signals; it has no extension APIs, makes no network calls, reads no page data, and does not click, seek, or skip ads.

Streaming players change their DOM often, so selectors may need maintenance. Debug logging in the popup prints signal types and scores only; it does not print page text or URLs.

## Run locally in Safari on Mac

Build a clean local package:

```sh
sh scripts/package-safari-macos.sh
```

Then load `dist/intermission-safari-extension.zip` or the generated folder with Safari > Settings > Developer > Add Temporary Extension. Safari removes temporary extensions after 24 hours or when Safari quits.

For a persistent local app build with Xcode:

```sh
sh scripts/package-safari-macos.sh --xcode
```

Full steps are in `docs/safari-macos-local.md`. The full build logic is in `docs/build-logic.md`. The generated Xcode project should be reviewed like code: no extra entitlements, no network code in the native wrapper, and no third-party dependencies.

## Origin

Forked from JackF-22/Intermission and hardened for a local-only Safari build. The upstream diagnostic snapshot feature was removed. YouTube code is retained but marked disabled, unloaded in the manifest, and inert if loaded. Netflix and Prime Video detectors were added.
