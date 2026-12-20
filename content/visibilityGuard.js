// Main-world background playback guard for supported streaming sites.
//
// Many players pause ads when Safari reports the tab as hidden or unfocused.
// This local script runs at document_start in the page world and neutralizes
// only those visibility/focus signals. It has no extension APIs, makes no
// network calls, reads no page data, and does not click, seek, or skip ads.
(function () {
  // Do not leave a named marker on window. The guard still changes page
  // visibility behavior, so its effects can be inferred, but page code and
  // cookies cannot read this script or extension storage from here.

  const blockedDocumentEvents = new Set(["visibilitychange", "webkitvisibilitychange"]);
  const blockedWindowEvents = new Set(["blur", "focusout", "mouseleave"]);

  function defineVisible(target, property, value) {
    try {
      Object.defineProperty(target, property, {
        configurable: true,
        enumerable: true,
        get() {
          return value;
        },
      });
    } catch (e) {
      // Some player frames may lock these properties; event blocking below
      // still covers the common pause path.
    }
  }

  for (const target of [Document.prototype, document]) {
    defineVisible(target, "hidden", false);
    defineVisible(target, "visibilityState", "visible");
    defineVisible(target, "webkitHidden", false);
    defineVisible(target, "webkitVisibilityState", "visible");
  }

  try {
    Document.prototype.hasFocus = function hasFocus() {
      return true;
    };
  } catch (e) {
    // Ignore locked prototypes.
  }

  // Some players do not pause from visibility events directly. They notice
  // requestAnimationFrame or requestVideoFrameCallback stopped in a hidden
  // tab and pause themselves. Keep those callbacks firing with a timer
  // fallback while preserving single-call semantics.
  try {
    const nativeRequestAnimationFrame = window.requestAnimationFrame.bind(window);
    const nativeCancelAnimationFrame = window.cancelAnimationFrame.bind(window);
    let nextFrameId = 1;
    const pendingFrames = new Map();
    window.requestAnimationFrame = function requestAnimationFrame(callback) {
      const id = nextFrameId++;
      let done = false;
      const run = (timestamp) => {
        if (done) return;
        done = true;
        pendingFrames.delete(id);
        callback(timestamp);
      };
      const nativeId = nativeRequestAnimationFrame(run);
      const timerId = setTimeout(() => run(performance.now()), 50);
      pendingFrames.set(id, { nativeId, timerId });
      return id;
    };
    window.cancelAnimationFrame = function cancelAnimationFrame(id) {
      const pending = pendingFrames.get(id);
      if (!pending) return nativeCancelAnimationFrame(id);
      clearTimeout(pending.timerId);
      nativeCancelAnimationFrame(pending.nativeId);
      pendingFrames.delete(id);
    };
  } catch (e) {
    // Ignore locked animation-frame APIs.
  }

  try {
    const proto = HTMLVideoElement.prototype;
    const nativeRequestVideoFrameCallback = proto.requestVideoFrameCallback;
    const nativeCancelVideoFrameCallback = proto.cancelVideoFrameCallback;
    if (nativeRequestVideoFrameCallback) {
      let nextVideoFrameId = 1;
      const pendingVideoFrames = new Map();
      proto.requestVideoFrameCallback = function requestVideoFrameCallback(callback) {
        const id = nextVideoFrameId++;
        let done = false;
        const run = (now, metadata) => {
          if (done) return;
          done = true;
          pendingVideoFrames.delete(id);
          callback(now, metadata || {
            presentationTime: performance.now(),
            expectedDisplayTime: performance.now(),
            width: this.videoWidth || 0,
            height: this.videoHeight || 0,
            mediaTime: this.currentTime || 0,
            presentedFrames: 0,
            processingDuration: 0,
          });
        };
        const nativeId = nativeRequestVideoFrameCallback.call(this, run);
        const timerId = setTimeout(() => run(performance.now()), 100);
        pendingVideoFrames.set(id, { nativeId, timerId, video: this });
        return id;
      };
      if (nativeCancelVideoFrameCallback) {
        proto.cancelVideoFrameCallback = function cancelVideoFrameCallback(id) {
          const pending = pendingVideoFrames.get(id);
          if (!pending) return nativeCancelVideoFrameCallback.call(this, id);
          clearTimeout(pending.timerId);
          nativeCancelVideoFrameCallback.call(pending.video, pending.nativeId);
          pendingVideoFrames.delete(id);
        };
      }
    }
  } catch (e) {
    // Ignore locked video-frame APIs.
  }

  const nativeAddEventListener = EventTarget.prototype.addEventListener;
  const nativeRemoveEventListener = EventTarget.prototype.removeEventListener;

  function shouldBlock(target, type) {
    if (blockedDocumentEvents.has(type) && (target === document || target === window)) return true;
    if (blockedWindowEvents.has(type) && target === window) return true;
    return false;
  }

  EventTarget.prototype.addEventListener = function addEventListener(type, listener, options) {
    if (shouldBlock(this, type)) return;
    return nativeAddEventListener.call(this, type, listener, options);
  };

  EventTarget.prototype.removeEventListener = function removeEventListener(type, listener, options) {
    if (shouldBlock(this, type)) return;
    return nativeRemoveEventListener.call(this, type, listener, options);
  };

  // Cover inline handlers and listeners registered through other paths.
  for (const type of blockedDocumentEvents) {
    nativeAddEventListener.call(
      document,
      type,
      (event) => {
        event.stopImmediatePropagation();
        event.stopPropagation();
      },
      true
    );
    nativeAddEventListener.call(
      window,
      type,
      (event) => {
        event.stopImmediatePropagation();
        event.stopPropagation();
      },
      true
    );
  }

  for (const type of blockedWindowEvents) {
    nativeAddEventListener.call(
      window,
      type,
      (event) => {
        // Only stop the window losing focus, not normal element blur inside
        // the player or page controls.
        if (event.target === window || event.target === document) {
          event.stopImmediatePropagation();
          event.stopPropagation();
        }
      },
      true
    );
  }
})();
