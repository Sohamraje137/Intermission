// Prime Video: the web player exposes ad timer elements during breaks. Timer
// nodes can remain in the DOM while empty, so require visible text. The
// shared detector also catches overlay labels such as "Ad 0:20".
(function () {
  window.IntermissionHeuristics.start("primevideo", {
    selectors: [
      { selector: ".atvwebplayersdk-ad-timer", requireText: true },
      { selector: ".atvwebplayersdk-adtimeindicator-text", requireText: true },
      { selector: ".atvwebplayersdk-ad-timer-remaining-time", requireText: true },
      { selector: '[class*="adOverlay"]', requireText: true, weight: 1 },
    ],
    iframeHints: ["doubleclick.net", "imasdk.googleapis.com"],
  });
})();
