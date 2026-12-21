import { defineBackground } from 'wxt/sandbox';

export default defineBackground(() => {
  chrome.sidePanel
    ?.setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {
      // Older Chromium builds without setPanelBehavior still open via manifest default_path.
    });
});
