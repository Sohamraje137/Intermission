// Disney+: curated player signals plus the shared ad-label/token detector.
// Disney player markup is minified and changes, so keep several independent
// signals rather than relying on one class name.
(function () {
  window.IntermissionHeuristics.start("disneyplus", {
    selectors: [
      '[data-testid="ad-badge"]',
      '[data-testid="ad-countdown"]',
      '[data-testid^="ad-"]',
      '[data-testid$="-ad"]',
      '[aria-label^="Ad "]',
      '[aria-label^="Advertisement"]',
    ],
    iframeHints: ["doubleclick.net", "imasdk.googleapis.com"],
  });
})();
