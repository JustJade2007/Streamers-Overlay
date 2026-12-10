'use strict';

(() => {
  const badgeEl = document.getElementById('version-badge');
  const statusEl = document.getElementById('status-text');
  const fillEl = document.getElementById('progress-fill');

  if (window.overlayAPI && typeof window.overlayAPI.onUpdaterProgress === 'function') {
    window.overlayAPI.onUpdaterProgress((payload) => {
      if (!payload || typeof payload !== 'object') return;
      if (payload.versionLabel) {
        badgeEl.textContent = String(payload.versionLabel);
      }
      if (payload.status) {
        statusEl.textContent = String(payload.status);
      }
      if (typeof payload.progress === 'number' && Number.isFinite(payload.progress)) {
        const pct = Math.max(0, Math.min(100, Math.round(payload.progress * 100)));
        fillEl.style.width = `${pct}%`;
      }
    });
  }
})();
