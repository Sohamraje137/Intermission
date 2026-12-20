// Max / HBO Max: explicit ad test ids and labels plus shared heuristics.
(function () {
  window.IntermissionHeuristics.start("max", {
    selectors: [
      '[data-testid="ad-badge"]',
      '[data-testid="ad-countdown"]',
      '[data-testid^="ad-"]',
      '[data-testid$="-ad"]',
      '[aria-label^="Ad "]',
      '[aria-label^="Advertisement"]',
    ],
    iframeHints: ["doubleclick.net", "imasdk.googleapis.com", "freewheel", "fwmrm.net"],
  });
})();
