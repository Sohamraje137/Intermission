import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const runtimeFiles = [
  "manifest.json",
  "background.js",
  ...walk(join(root, "content")).map((file) => relative(root, file)),
  ...walk(join(root, "popup")).map((file) => relative(root, file)),
].filter((file) => /\.(js|html|css|json)$/.test(file) && file !== "content/youtube.js");

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const bannedPatterns = [
  [/\bfetch\s*\(/, "fetch network call"],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest network call"],
  [/\bWebSocket\b/, "WebSocket network call"],
  [/\bEventSource\b/, "EventSource network call"],
  [/\bsendBeacon\b/, "sendBeacon network call"],
  [/\bRTCPeerConnection\b/, "WebRTC network surface"],
  [/\bimportScripts\s*\(/, "importScripts remote/dynamic code"],
  [/\bimport\s*\(/, "dynamic import"],
  [/\beval\s*\(/, "eval dynamic code"],
  [/\bnew\s+Function\b/, "Function constructor dynamic code"],
  [/document\.write\s*\(/, "document.write injection"],
  [/createElement\s*\(\s*["'](?:script|iframe|object|embed)["']/, "dynamic script/frame injection"],
  [/\bwindow\.open\s*\(/, "window.open navigation"],
  [/location\s*(?:\.href)?\s*=/, "location assignment navigation"],
  [/document\.cookie/, "cookie access"],
  [/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/, "page storage access"],
  [/\bonMessageExternal\b|\bexternally_connectable\b/, "external page messaging"],
  [/\bnativeMessaging\b|sendNativeMessage|connectNative/, "native messaging bridge"],
  [/\bdebugger\b/, "debugger permission/API"],
  [/\b(?:chrome|browser|api)\.(?:webRequest|cookies|history|downloads|scripting)\b/, "high-risk extension API"],
  [/navigator\.clipboard/, "clipboard access"],
  [/\.innerHTML\s*=(?!\s*["']{2})/, "innerHTML with non-empty value"],
];

const failures = [];
for (const file of runtimeFiles) {
  const text = readFileSync(join(root, file), "utf8");
  for (const [pattern, label] of bannedPatterns) {
    if (pattern.test(text)) failures.push(`${file}: banned ${label} (${pattern})`);
  }
}

const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const allowedPermissions = new Set(["tabs", "storage", "commands"]);
for (const permission of manifest.permissions || []) {
  if (!allowedPermissions.has(permission)) failures.push(`manifest.json: permission not allowed: ${permission}`);
}
for (const key of ["externally_connectable", "web_accessible_resources", "update_url", "key"]) {
  if (key in manifest) failures.push(`manifest.json: banned top-level key: ${key}`);
}

const allowedHostPatterns = new Set([
  "*://*.hulu.com/*",
  "*://*.disneyplus.com/*",
  "*://*.peacocktv.com/*",
  "*://*.max.com/*",
  "*://*.hbomax.com/*",
  "*://*.netflix.com/*",
  "*://*.primevideo.com/*",
  "*://*.amazon.com/gp/video/*",
  "*://*.amazon.com/Amazon-Video/*",
]);
for (const pattern of manifest.host_permissions || []) {
  if (!allowedHostPatterns.has(pattern)) failures.push(`manifest.json: host permission not allowed: ${pattern}`);
}
for (const script of manifest.content_scripts || []) {
  for (const pattern of script.matches || []) {
    if (!allowedHostPatterns.has(pattern)) failures.push(`manifest.json: content script match not allowed: ${pattern}`);
  }
}

const csp = manifest.content_security_policy?.extension_pages || "";
for (const required of ["script-src 'self'", "object-src 'none'", "connect-src 'none'"]) {
  if (!csp.includes(required)) failures.push(`manifest.json: CSP missing ${required}`);
}

if (failures.length) {
  console.error("Security check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Security check passed for ${runtimeFiles.length} runtime files.`);
