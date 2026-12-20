// Main-world background playback guard for supported streaming sites.
//
// Many players pause ads when Safari reports the tab as hidden or unfocused.
// This local script runs at document_start in the page world and neutralizes
// only those visibility/focus signals. It has no extension APIs, makes no
// network calls, reads no page data, and does not click, seek, or skip ads.
(function () {
  if (window.__intermissionVisibilityGuard) return;
  Object.defineProperty(window, "__intermissionVisibilityGuard", {
    value: true,
    configurable: false,
    enumerable: false,
    writable: false,
  });

  const blockedDocumentEvents = new Set(["visibilitychange", "webkitvisibilitychange"]);
  const blockedWindowEvents = new Set(["blur", "focusout"]);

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
