import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));

test("manifest keeps only the intended sites and permissions", () => {
  assert.deepEqual(manifest.permissions, ["tabs", "storage", "commands"]);
  assert.equal(manifest.host_permissions.some((pattern) => pattern.includes("youtube")), false);
  assert.equal(manifest.host_permissions.some((pattern) => pattern.includes("netflix")), true);
  assert.equal(manifest.host_permissions.some((pattern) => pattern.includes("primevideo")), true);
  assert.equal(manifest.host_permissions.some((pattern) => pattern.includes("peacocktv")), true);
  assert.equal(manifest.host_permissions.some((pattern) => pattern.includes("hbomax")), true);
});

test("removed unsafe features stay removed", () => {
  assert.equal(existsSync(new URL("../content/youtube.js", import.meta.url)), true);
  const youtube = readFileSync(new URL("../content/youtube.js", import.meta.url), "utf8");
  assert.match(youtube, /DISABLED: YouTube support is intentionally off/);
  assert.match(youtube, /return; \/\/ Disabled in this fork/);
  assert.equal(JSON.stringify(manifest).includes("youtube.js"), false);
  const background = readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const heuristics = readFileSync(new URL("../content/adHeuristics.js", import.meta.url), "utf8");
  const popup = readFileSync(new URL("../popup/popup.js", import.meta.url), "utf8");
  assert.equal(background.includes("debugger"), false);
  assert.equal(heuristics.includes("snapshot"), false);
  assert.equal(popup.includes("clipboard"), false);
});

test("background playback guard is main-world and document-start", () => {
  const guard = manifest.content_scripts.find((script) =>
    script.js.includes("content/visibilityGuard.js")
  );
  assert.ok(guard);
  assert.equal(guard.world, "MAIN");
  assert.equal(guard.run_at, "document_start");
  assert.equal(guard.all_frames, true);
  assert.deepEqual(guard.matches, manifest.host_permissions);
  const source = readFileSync(new URL("../content/visibilityGuard.js", import.meta.url), "utf8");
  assert.match(source, /visibilityState/);
  assert.match(source, /requestAnimationFrame/);
  assert.match(source, /requestVideoFrameCallback/);
  assert.match(source, /mouseleave/);
  assert.equal(source.includes("fetch("), false);
});

test("site detector files exist for every supported service", () => {
  for (const file of [
    "hulu.js",
    "disneyplus.js",
    "peacock.js",
    "hbomax.js",
    "netflix.js",
    "primevideo.js",
  ]) {
    assert.equal(existsSync(new URL(`../content/${file}`, import.meta.url)), true, file);
  }
});

test("ad fast-forward is opt-in and restores playback rate", () => {
  const common = readFileSync(new URL("../content/common.js", import.meta.url), "utf8");
  const background = readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const popup = readFileSync(new URL("../popup/popup.js", import.meta.url), "utf8");
  assert.match(common, /fastForwardAds: false/);
  assert.match(common, /FAST_FORWARD_RATE = 4/);
  assert.match(common, /restorePlaybackRate/);
  assert.match(background, /values\.fastForwardAds = false/);
  assert.match(popup, /fastForwardToggle/);
});

test("unmute recovery handles stale frames and swapped videos", () => {
  const background = readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const common = readFileSync(new URL("../content/common.js", import.meta.url), "utf8");
  const heuristics = readFileSync(new URL("../content/adHeuristics.js", import.meta.url), "utf8");
  assert.match(background, /AD_FRAME_STALE_MS/);
  assert.match(background, /scheduleAdFrameExpiry/);
  assert.match(common, /locallyMutedVideos/);
  assert.match(common, /replacement element/);
  assert.match(heuristics, /heartbeat: true/);
});

test("security gate passes", () => {
  const output = execFileSync(process.execPath, ["scripts/security-check.mjs"], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
  });
  assert.match(output, /Security check passed/);
});
