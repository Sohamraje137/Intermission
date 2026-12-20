// Intermission background script.
//
// Security model: no network calls, no remote code, no native messaging, and
// no externally connectable pages. Content scripts may only report ad state
// for their own supported site. DOM input can therefore affect mute state
// only; it cannot trigger navigation, downloads, clicks, or data access.
const api = globalThis.browser || globalThis.chrome;
const MAX_LOG_ENTRIES = 50;
const SITE_KEYS = new Set(["hulu", "disneyplus", "peacock", "max", "netflix", "primevideo"]);
const HOST_KEYS = [
  [/(^|\.)hulu\.com$/, "hulu"],
  [/(^|\.)disneyplus\.com$/, "disneyplus"],
  [/(^|\.)peacocktv\.com$/, "peacock"],
  [/(^|\.)(max|hbomax)\.com$/, "max"],
  [/(^|\.)netflix\.com$/, "netflix"],
  [/(^|\.)primevideo\.com$/, "primevideo"],
  [/(^|\.)amazon\.com$/, "primevideo"],
];

function storageArea(name) {
  return (api.storage && api.storage[name]) || api.storage.local;
}

function storageGet(areaName, keys) {
  return new Promise((resolve) => {
    try {
      const result = storageArea(areaName).get(keys, (data) => {
        void api.runtime.lastError;
        resolve(data || {});
      });
      if (result && typeof result.then === "function") {
        result.then((data) => resolve(data || {}), () => resolve({}));
      }
    } catch (e) {
      resolve({});
    }
  });
}

function storageSet(areaName, values) {
  return new Promise((resolve) => {
    try {
      const result = storageArea(areaName).set(values, () => {
        void api.runtime.lastError;
        resolve();
      });
      if (result && typeof result.then === "function") result.then(resolve, resolve);
    } catch (e) {
      resolve();
    }
  });
}

// Serialize read-modify-write updates so close-together messages cannot
// clobber each other's tab state.
let storageQueue = Promise.resolve();
function updateStorage(areaName, key, mutate) {
  storageQueue = storageQueue
    .then(async () => {
      const data = await storageGet(areaName, [key]);
      const next = mutate(data[key]);
      if (next !== undefined) await storageSet(areaName, { [key]: next });
    })
    .catch(() => {});
  return storageQueue;
}

function appendLog(entry) {
  return updateStorage("local", "adMuteLog", (log) => {
    const next = (Array.isArray(log) ? log : []).concat(entry);
    while (next.length > MAX_LOG_ENTRIES) next.shift();
    return next;
  });
}

function setTabState(tabId, state) {
  return updateStorage("session", "tabState", (tabState) => ({
    ...(tabState || {}),
    [tabId]: state,
  }));
}

function clearTabState(tabId) {
  return updateStorage("session", "tabState", (tabState) => {
    if (!tabState || !(tabId in tabState)) return undefined;
    const next = { ...tabState };
    delete next[tabId];
    return next;
  });
}

function setTabFlag(key, tabId, value) {
  return updateStorage("session", key, (map) => {
    const next = { ...(map || {}) };
    if (value) next[tabId] = true;
    else delete next[tabId];
    return next;
  });
}

async function getTabFlag(key, tabId) {
  const data = await storageGet("session", [key]);
  return !!(data[key] && data[key][tabId]);
}

function siteKeyForUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const hit = HOST_KEYS.find(([pattern]) => pattern.test(parsed.hostname));
    if (!hit) return null;
    if (hit[1] === "primevideo" && /(^|\.)amazon\.com$/.test(parsed.hostname)) {
      const path = parsed.pathname || "";
      if (!path.startsWith("/gp/video/") && !path.startsWith("/Amazon-Video/")) return null;
    }
    return hit[1];
  } catch (e) {
    return null;
  }
}

function isExtensionPage(sender) {
  if (!sender || sender.tab) return false;
  if (typeof sender.url !== "string") return false;
  return /^(chrome-extension|safari-web-extension|moz-extension):\/\//.test(sender.url);
}

function validTabId(tabId) {
  return Number.isInteger(tabId) && tabId >= 0;
}

function cleanDetail(detail) {
  if (!detail || typeof detail !== "object") return null;
  const clean = {};
  if (Number.isFinite(detail.score)) clean.score = Math.max(0, Math.min(20, detail.score));
  if (detail.initial === true) clean.initial = true;
  if (detail.heartbeat === true) clean.heartbeat = true;
  if (typeof detail.reason === "string") clean.reason = detail.reason.slice(0, 40);
  return Object.keys(clean).length ? clean : null;
}

api.runtime.onInstalled.addListener(async () => {
  const stored = await storageGet("local", ["enabledSites", "debug", "fastForwardAds"]);
  const enabledSites = { ...(stored.enabledSites || {}) };
  let changed = false;

  // Migrate the old internal Max key and drop unsupported sites.
  if (enabledSites.hbomax !== undefined && enabledSites.max === undefined) {
    enabledSites.max = enabledSites.hbomax;
    changed = true;
  }
  for (const key of Object.keys(enabledSites)) {
    if (!SITE_KEYS.has(key)) {
      delete enabledSites[key];
      changed = true;
    }
  }
  for (const key of SITE_KEYS) {
    if (enabledSites[key] === undefined) {
      enabledSites[key] = true;
      changed = true;
    }
  }

  const values = {};
  if (changed || !stored.enabledSites) values.enabledSites = enabledSites;
  if (stored.debug === undefined) values.debug = false;
  if (stored.fastForwardAds === undefined) values.fastForwardAds = false;
  if (Object.keys(values).length) await storageSet("local", values);
});

function tabsGet(tabId) {
  return new Promise((resolve) => {
    try {
      const result = api.tabs.get(tabId, (tab) => {
        void api.runtime.lastError;
        resolve(tab || null);
      });
      if (result && typeof result.then === "function") {
        result.then((tab) => resolve(tab || null), () => resolve(null));
      }
    } catch (e) {
      resolve(null);
    }
  });
}

function tabsUpdateMuted(tabId, muted) {
  return new Promise((resolve) => {
    try {
      const result = api.tabs.update(tabId, { muted }, (tab) => {
        const failed = !!api.runtime.lastError;
        resolve(!failed && !!tab);
      });
      if (result && typeof result.then === "function") {
        result.then((tab) => resolve(!!tab), () => resolve(false));
      }
    } catch (e) {
      resolve(false);
    }
  });
}

function mutedByThisExtension(tab) {
  const info = tab && tab.mutedInfo;
  return !!(
    info &&
    info.muted &&
    info.reason === "extension" &&
    info.extensionId === api.runtime.id
  );
}

let muteQueue = Promise.resolve();
function applyAdState(tabId, isAd) {
  muteQueue = muteQueue.then(() => applyAdStateNow(tabId, isAd)).catch(() => {});
  return muteQueue;
}

async function applyAdStateNow(tabId, isAd) {
  const tab = await tabsGet(tabId);
  if (!tab) return;

  const manual = await getTabFlag("manualMuted", tabId);
  const ours = (await getTabFlag("mutedByUs", tabId)) || (mutedByThisExtension(tab) && !manual);
  const tabMuted = !!(tab.mutedInfo && tab.mutedInfo.muted);

  if (isAd) {
    if (tabMuted) {
      if (ours) await setTabFlag("mutedByUs", tabId, true);
      return;
    }
    await setTabFlag("mutedByUs", tabId, true);
    const ok = await tabsUpdateMuted(tabId, true);
    if (!ok) await setTabFlag("mutedByUs", tabId, false);
  } else if (ours && tabMuted) {
    await tabsUpdateMuted(tabId, false);
    await setTabFlag("mutedByUs", tabId, false);
  } else if (ours) {
    await setTabFlag("mutedByUs", tabId, false);
  }
}

const AD_FRAME_STALE_MS = 15000;
const adFrameExpiryTimers = new Map();

function pruneAdFrames(frames, now) {
  const next = {};
  for (const [frameId, ts] of Object.entries(frames || {})) {
    // Older versions stored true instead of a timestamp. Treat those as
    // stale so an upgraded extension cannot stay muted forever.
    if (Number.isFinite(ts) && now - ts <= AD_FRAME_STALE_MS) next[frameId] = ts;
  }
  return next;
}

function scheduleAdFrameExpiry(tabId) {
  if (adFrameExpiryTimers.has(tabId)) clearTimeout(adFrameExpiryTimers.get(tabId));
  const timer = setTimeout(async () => {
    adFrameExpiryTimers.delete(tabId);
    let anyAd = false;
    await updateStorage("session", "adFrames", (all) => {
      const next = { ...(all || {}) };
      const frames = pruneAdFrames(next[tabId], Date.now());
      anyAd = Object.keys(frames).length > 0;
      if (anyAd) next[tabId] = frames;
      else delete next[tabId];
      return next;
    });
    if (anyAd) scheduleAdFrameExpiry(tabId);
    else await applyAdState(tabId, false);
  }, AD_FRAME_STALE_MS + 1000);
  adFrameExpiryTimers.set(tabId, timer);
}

function trackFrameAdState(tabId, frameId, isAd) {
  let result = !!isAd;
  return updateStorage("session", "adFrames", (all) => {
    const next = { ...(all || {}) };
    const frames = pruneAdFrames(next[tabId], Date.now());
    if (isAd) frames[frameId] = Date.now();
    else delete frames[frameId];
    result = Object.keys(frames).length > 0;
    if (result) next[tabId] = frames;
    else delete next[tabId];
    return next;
  }).then(() => {
    if (result) scheduleAdFrameExpiry(tabId);
    return result;
  });
}

async function setManualMute(tabId, muted) {
  await setTabFlag("manualMuted", tabId, muted);
  const ok = await tabsUpdateMuted(tabId, muted);
  if (!ok && muted) await setTabFlag("manualMuted", tabId, false);
  return ok;
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return false;

  if (message.type === "AD_STATE") {
    const tabId = sender && sender.tab && sender.tab.id;
    const senderSite = siteKeyForUrl(sender && sender.url);
    if (
      !validTabId(tabId) ||
      !SITE_KEYS.has(message.site) ||
      senderSite !== message.site ||
      typeof message.isAd !== "boolean"
    ) {
      return false;
    }

    const frameId = Number.isInteger(sender.frameId) ? sender.frameId : 0;
    const detail = cleanDetail(message.detail);
    const ts = Number.isFinite(message.ts) ? message.ts : Date.now();

    trackFrameAdState(tabId, frameId, message.isAd).then(async (anyAd) => {
      await applyAdState(tabId, anyAd);
      await setTabState(tabId, { site: message.site, isAd: anyAd, detail, ts });
    });

    if (!(detail && ((detail.initial && !message.isAd) || detail.heartbeat))) {
      appendLog({ site: message.site, isAd: message.isAd, ts });
    }
    return false;
  }

  if (message.type === "MANUAL_MUTE") {
    if (!isExtensionPage(sender) || !validTabId(message.tabId) || typeof message.muted !== "boolean") {
      return false;
    }
    setManualMute(message.tabId, message.muted).then((ok) => sendResponse({ ok }));
    return true;
  }

  if (message.type === "GET_TAB_STATE") {
    if (!isExtensionPage(sender) || !validTabId(message.tabId)) return false;
    storageGet("session", ["tabState"]).then(({ tabState }) => {
      sendResponse({ state: (tabState && tabState[message.tabId]) || null });
    });
    return true;
  }

  return false;
});

api.tabs.onRemoved.addListener((tabId) => {
  clearTabState(tabId);
  trackFrameAdState(tabId, -1, false);
  setTabFlag("mutedByUs", tabId, false);
  setTabFlag("manualMuted", tabId, false);
});

api.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo || typeof changeInfo.url !== "string") return;
  const newSite = siteKeyForUrl(changeInfo.url);
  const { tabState } = await storageGet("session", ["tabState"]);
  const current = tabState && tabState[tabId];
  if (!current || current.site === newSite) return;

  await clearTabState(tabId);
  await updateStorage("session", "adFrames", (all) => {
    if (!all || !all[tabId]) return undefined;
    const next = { ...all };
    delete next[tabId];
    return next;
  });
  await applyAdState(tabId, false);
});

api.commands.onCommand.addListener((command) => {
  if (command !== "toggle-mute") return;
  api.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    void api.runtime.lastError;
    const tab = tabs && tabs[0];
    if (!tab || !validTabId(tab.id)) return;
    setManualMute(tab.id, !(tab.mutedInfo && tab.mutedInfo.muted));
  });
});
