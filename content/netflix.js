// Netflix: the player exposes an ads info overlay during ad breaks. Recent
// player builds show ads-info-container and ads-info-text even when no
// countdown is present, so presence of the container is the primary signal.
(function () {
  window.IntermissionHeuristics.start("netflix", {
    selectors: [
      '[data-uia="ads-info-container"]',
      { selector: '[data-uia="ads-info-text"]', requireText: true },
      { selector: '[data-uia="ads-info-time"]', requireText: true },
    ],
    // Netflix browse rows can contain promotional copy under the player.
    excludeSelectors: ['[data-uia="billboard"]', '[data-uia="row"]'],
  });
})();
