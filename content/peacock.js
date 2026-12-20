// Peacock: ad test ids plus the countdown element observed during breaks.
// The countdown alone is weaker than an explicit ad marker because countdown
// UI can also appear around episode transitions, so it contributes one point
// and needs another shared signal before muting.
(function () {
  window.IntermissionHeuristics.start("peacock", {
    selectors: [
      '[data-testid^="ad-"]',
      '[data-testid$="-ad"]',
      { selector: '[data-testid="countdown"]', requireText: true, weight: 1 },
    ],
    iframeHints: ["doubleclick.net", "imasdk.googleapis.com", "freewheel", "fwmrm.net"],
  });
})();
