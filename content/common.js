// Shared helpers for every content script. Local only: settings come from
// extension storage, ad state goes to the background script, and the video
// element fallback mutes media in this frame. No network APIs are used here.
(function () {
  const api = globalThis.browser || globalThis.chrome;
  const HOST = location.hostname;
  const IS_TOP = window.top === window;
  const settings = { enabledSites: {}, debug: false, fastForwardAds: false };
  const FAST_FORWARD_RATE = 4;
  const readyCallbacks = [];
  const changeListeners = [];
  let ready = false;

  // Local video mute fallback for Safari builds where tab muting is limited.
  // We remember each element's prior mute state and only restore elements we
  // muted ourselves, so a user's own mute is never undone by an ad ending.
  const locallyMuted = new WeakMap();
  const locallyMutedVideos = new Set();
  const priorPlaybackRates = new WeakMap();
  let localMuteActive = false;
  let localMuteTimer = null;

  function contextAlive() {
    try {
      return !!(api && api.runtime && api.runtime.id);
    } catch (e) {
      return false;
    }
  }

  function applyStored(stored) {
    if (!stored || typeof stored !== "object") return;
    if (stored.enabledSites && typeof stored.enabledSites === "object") {
      settings.enabledSites = stored.enabledSites;
    }
    if (stored.debug !== undefined) settings.debug = !!stored.debug;
    if (stored.fastForwardAds !== undefined) settings.fastForwardAds = !!stored.fastForwardAds;
  }

  function finishReady() {
    if (ready) return;
    ready = true;
    readyCallbacks.splice(0).forEach((cb) => cb());
  }

  try {
    const maybePromise = api.storage.local.get(["enabledSites", "debug", "fastForwardAds"], (stored) => {
      applyStored(stored || {});
      finishReady();
    });
    if (maybePromise && typeof maybePromise.then === "function") {
      maybePromise.then((stored) => {
        applyStored(stored || {});
        finishReady();
      }, finishReady);
    }
    api.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const next = {};
      if (changes.enabledSites) next.enabledSites = changes.enabledSites.newValue || {};
      if (changes.debug) next.debug = changes.debug.newValue;
      if (changes.fastForwardAds) next.fastForwardAds = changes.fastForwardAds.newValue;
      applyStored(next);
      changeListeners.forEach((cb) => cb());
    });
  } catch (e) {
    finishReady();
  }

  function onReady(cb) {
    if (ready) cb();
    else readyCallbacks.push(cb);
  }

  function onSettingsChange(cb) {
    changeListeners.push(cb);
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

  function reportAdState(isAd, detail, siteKey) {
    if (!contextAlive()) return;
    try {
      const result = api.runtime.sendMessage({
        type: "AD_STATE",
        site: siteKey,
        isTop: IS_TOP,
        isAd: !!isAd,
        detail: cleanDetail(detail),
        ts: Date.now(),
      });
      if (result && typeof result.catch === "function") result.catch(() => {});
    } catch (e) {
      // Extension context can be invalidated on navigation or reload.
    }
  }

  function debugLog(...args) {
    if (settings.debug) console.log(`[Intermission:${HOST}]`, ...args);
  }

  function isSiteEnabled(siteKey) {
    return settings.enabledSites[siteKey] !== false;
  }

  function collectVideos() {
    const videos = new Set(document.querySelectorAll("video"));
    // Players sometimes place media inside open shadow roots.
    for (const el of document.querySelectorAll("*")) {
      if (el.shadowRoot) {
        el.shadowRoot.querySelectorAll("video").forEach((video) => videos.add(video));
      }
    }
    return [...videos];
  }

  function restorePlaybackRate(video) {
    if (!priorPlaybackRates.has(video)) return;
    const priorRate = priorPlaybackRates.get(video);
    // Restore only if the player/user has not chosen another rate since we
    // applied fast-forward.
    if (Math.abs(video.playbackRate - FAST_FORWARD_RATE) < 0.01) {
      video.playbackRate = priorRate;
    }
    priorPlaybackRates.delete(video);
  }

  function applyLocalMute() {
    if (!localMuteActive) return;
    for (const video of collectVideos()) {
      if (!locallyMuted.has(video)) locallyMuted.set(video, !!video.muted);
      locallyMutedVideos.add(video);
      if (!video.muted) video.muted = true;
      if (settings.fastForwardAds) {
        if (!priorPlaybackRates.has(video)) {
          priorPlaybackRates.set(video, video.playbackRate || 1);
        }
        if (Math.abs(video.playbackRate - FAST_FORWARD_RATE) >= 0.01) {
          video.playbackRate = FAST_FORWARD_RATE;
        }
      } else {
        restorePlaybackRate(video);
      }
    }
  }

  function setLocalAdMute(isAd) {
    localMuteActive = !!isAd;
    if (localMuteTimer !== null) {
      clearInterval(localMuteTimer);
      localMuteTimer = null;
    }
    if (localMuteActive) {
      applyLocalMute();
      // Some players swap or unmute the element during an ad break.
      localMuteTimer = setInterval(applyLocalMute, 250);
      return;
    }
    const currentVideos = collectVideos();
    const hadUnmutedVideo = [...locallyMutedVideos].some(
      (video) => locallyMuted.get(video) === false,
    );
    for (const video of new Set([...currentVideos, ...locallyMutedVideos])) {
      restorePlaybackRate(video);
      if (locallyMuted.has(video)) {
        video.muted = locallyMuted.get(video);
        locallyMuted.delete(video);
      } else if (hadUnmutedVideo && currentVideos.includes(video) && video.muted) {
        // Some players swap in a new muted video element when the show
        // resumes. If the ad started from an unmuted show, restore sound on
        // the replacement element too.
        video.muted = false;
      }
    }
    locallyMutedVideos.clear();
  }

  window.addEventListener("pagehide", () => setLocalAdMute(false), { once: true });

  window.IntermissionCommon = {
    reportAdState,
    debugLog,
    isSiteEnabled,
    onReady,
    onSettingsChange,
    contextAlive,
    setLocalAdMute,
    HOST,
    IS_TOP,
  };
})();
