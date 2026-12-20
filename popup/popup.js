// Popup UI. Local extension APIs only; page-controlled values are rendered
// with textContent, never as HTML.
const api = globalThis.browser || globalThis.chrome;
const siteCheckboxes = document.querySelectorAll("[data-site]");
const debugToggle = document.getElementById("debugToggle");
const fastForwardToggle = document.getElementById("fastForwardToggle");
const manualToggle = document.getElementById("manualToggle");
const logEl = document.getElementById("log");
const statusChip = document.getElementById("statusChip");
const statusHeadline = document.getElementById("statusHeadline");
const statusSub = document.getElementById("statusSub");

const SITE_LABELS = {
  hulu: "Hulu",
  disneyplus: "Disney+",
  peacock: "Peacock",
  max: "Max / HBO Max",
  netflix: "Netflix",
  primevideo: "Prime Video",
};

let activeTabId = null;

function callApi(fn, ...args) {
  return new Promise((resolve) => {
    try {
      const result = fn(...args, (value) => {
        void api.runtime.lastError;
        resolve(value);
      });
      if (result && typeof result.then === "function") {
        result.then(resolve, () => resolve(undefined));
      }
    } catch (e) {
      resolve(undefined);
    }
  });
}

function renderStatus(tabState) {
  statusChip.classList.remove("status--ad", "status--show", "status--unknown");
  if (!tabState || !SITE_LABELS[tabState.site]) {
    statusChip.classList.add("status--unknown");
    statusHeadline.textContent = "Not on a supported site";
    statusSub.textContent = "Open Hulu, Disney+, Peacock, Max, Netflix, or Prime Video";
    return;
  }
  statusChip.classList.add(tabState.isAd ? "status--ad" : "status--show");
  statusHeadline.textContent = tabState.isAd ? "Ad break, muted" : "Playing, sound on";
  statusSub.textContent = SITE_LABELS[tabState.site];
}

function renderManualButton(tab) {
  const muted = !!(tab && tab.mutedInfo && tab.mutedInfo.muted);
  manualToggle.textContent = muted ? "Unmute this tab" : "Mute this tab";
  manualToggle.dataset.muted = muted ? "true" : "false";
}

async function loadActiveTabAndStatus() {
  const tabs = await callApi(api.tabs.query.bind(api.tabs), {
    active: true,
    currentWindow: true,
  });
  const tab = tabs && tabs[0];
  if (!tab || !Number.isInteger(tab.id)) {
    renderStatus(null);
    return;
  }
  activeTabId = tab.id;
  renderManualButton(tab);
  const response = await callApi(api.runtime.sendMessage.bind(api.runtime), {
    type: "GET_TAB_STATE",
    tabId: tab.id,
  });
  renderStatus(response && response.state);
}

function renderLog(entries) {
  logEl.replaceChildren();
  const safeEntries = (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && SITE_LABELS[entry.site] && Number.isFinite(entry.ts))
    .slice(-50)
    .reverse();
  if (!safeEntries.length) {
    const empty = document.createElement("div");
    empty.className = "log-empty";
    empty.textContent = "No activity yet.";
    logEl.appendChild(empty);
    return;
  }
  for (const entry of safeEntries) {
    const div = document.createElement("div");
    div.className = `log-entry ${entry.isAd ? "ad-on" : "ad-off"}`;
    const time = new Date(entry.ts).toLocaleTimeString();
    div.textContent = `${time}  ${SITE_LABELS[entry.site]} — ${entry.isAd ? "muted" : "unmuted"}`;
    logEl.appendChild(div);
  }
}

async function loadSettings() {
  const data = (await callApi(api.storage.local.get.bind(api.storage.local), [
    "enabledSites",
    "debug",
    "fastForwardAds",
    "adMuteLog",
  ])) || {};
  const enabledSites = data.enabledSites || {};
  siteCheckboxes.forEach((checkbox) => {
    checkbox.checked = enabledSites[checkbox.dataset.site] !== false;
  });
  debugToggle.checked = !!data.debug;
  fastForwardToggle.checked = !!data.fastForwardAds;
  renderLog(data.adMuteLog || []);
}

siteCheckboxes.forEach((checkbox) => {
  checkbox.addEventListener("change", async () => {
    const data = (await callApi(api.storage.local.get.bind(api.storage.local), ["enabledSites"])) || {};
    const enabledSites = { ...(data.enabledSites || {}) };
    // Remove legacy or unsupported keys whenever settings are saved.
    for (const key of Object.keys(enabledSites)) {
      if (!SITE_LABELS[key]) delete enabledSites[key];
    }
    enabledSites[checkbox.dataset.site] = checkbox.checked;
    await callApi(api.storage.local.set.bind(api.storage.local), { enabledSites });
  });
});

fastForwardToggle.addEventListener("change", () => {
  callApi(api.storage.local.set.bind(api.storage.local), {
    fastForwardAds: fastForwardToggle.checked,
  });
});

debugToggle.addEventListener("change", () => {
  callApi(api.storage.local.set.bind(api.storage.local), { debug: debugToggle.checked });
});

manualToggle.addEventListener("click", async () => {
  if (!Number.isInteger(activeTabId)) return;
  const nextMuted = manualToggle.dataset.muted !== "true";
  const response = await callApi(api.runtime.sendMessage.bind(api.runtime), {
    type: "MANUAL_MUTE",
    tabId: activeTabId,
    muted: nextMuted,
  });
  if (response && response.ok) {
    renderManualButton({ mutedInfo: { muted: nextMuted } });
  }
});

api.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.adMuteLog) {
    renderLog(changes.adMuteLog.newValue || []);
  }
  if (areaName === "session" && changes.tabState && activeTabId !== null) {
    const tabState = changes.tabState.newValue || {};
    renderStatus(tabState[activeTabId] || null);
  }
});

loadActiveTabAndStatus();
loadSettings();
