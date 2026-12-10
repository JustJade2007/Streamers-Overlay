(function () {
  'use strict';

  const container = document.getElementById('viewers-container');
  const chrome = window.OverlayChrome.initOverlayChrome('viewers', 'Viewer Count', {
    minWidth: 160,
    minHeight: 56
  });

  let settings = window.OverlayDefaults.deepClone(window.OverlayDefaults.DEFAULT_SETTINGS);
  let viewerState = {
    platforms: {
      twitch: { viewers: null, live: false },
      kick: { viewers: null, live: false },
      youtube: { viewers: null, live: false, streamCount: 0 },
      tiktok: { viewers: null, live: false }
    },
    total: 0
  };

  function hexToRgba(hex, opacity) {
    const clean = String(hex || '#0e1018').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const r = parseInt(full.slice(0, 2), 16) || 14;
    const g = parseInt(full.slice(2, 4), 16) || 16;
    const b = parseInt(full.slice(4, 6), 16) || 24;
    const a = Math.min(1, Math.max(0, Number(opacity) ?? 0.78));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  function createEyeIcon(size) {
    const span = document.createElement('span');
    span.className = 'viewer-eye-icon';
    span.style.width = `${size}px`;
    span.style.height = `${size}px`;
    span.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    return span;
  }

  function render() {
    const v = settings.viewersOverlay || {};
    const iconSize = Math.max(12, Math.min(36, Number(v.iconSize) || 18));

    container.className = [
      'viewers-container',
      v.layout === 'vertical' ? 'layout-vertical' : 'layout-horizontal'
    ].join(' ');

    container.innerHTML = '';

    const enabledPlatforms = ['twitch', 'kick', 'youtube', 'tiktok'].filter((id) => {
      const cfg = settings.platforms?.[id];
      return Boolean(cfg?.enabled && String(cfg?.username || '').trim());
    });

    const visibleItems = [];
    let visibleTotal = 0;

    for (const id of enabledPlatforms) {
      const entry = viewerState.platforms?.[id] || { viewers: null, live: false };
      const isLive = Boolean(entry.live);
      const count = typeof entry.viewers === 'number' && Number.isFinite(entry.viewers) ? entry.viewers : 0;

      if (!v.showZeroWhenOffline && (!isLive || count === 0)) {
        continue;
      }

      if (isLive && count > 0) {
        visibleTotal += count;
      }

      visibleItems.push({ id, isLive, count });
    }

    if (visibleItems.length === 0) {
      if (!v.locked) {
        const bar = document.createElement('div');
        bar.className = 'viewers-pill-bar';
        const hint = document.createElement('span');
        hint.className = 'viewer-empty-hint';
        hint.textContent = 'No connected sources';
        bar.appendChild(hint);
        container.appendChild(bar);
      }
      return;
    }

    const bar = document.createElement('div');
    bar.className = 'viewers-pill-bar';

    for (const item of visibleItems) {
      const row = document.createElement('div');
      row.className = item.isLive ? 'viewer-item' : 'viewer-item is-offline';

      const iconEl = window.IconRenderer.createIconElement(item.id, settings, iconSize);
      if (iconEl) row.appendChild(iconEl);

      const num = document.createElement('span');
      num.textContent = item.count.toLocaleString();
      row.appendChild(num);

      bar.appendChild(row);
    }

    if (v.showTotal) {
      const totalRow = document.createElement('div');
      totalRow.className = 'viewer-item viewer-total';
      totalRow.title = 'Total Viewers';
      totalRow.appendChild(createEyeIcon(iconSize));
      const totalNum = document.createElement('span');
      totalNum.textContent = visibleTotal.toLocaleString();
      totalRow.appendChild(totalNum);
      bar.appendChild(totalRow);
    }

    container.appendChild(bar);
  }

  function applySettings(nextSettings) {
    settings = nextSettings;
    const v = settings.viewersOverlay || {};
    const rootStyle = document.documentElement.style;

    rootStyle.setProperty('--viewers-size', `${Number(v.fontSize) || 15}px`);
    rootStyle.setProperty('--viewers-bg', hexToRgba(v.bgColor, v.bgOpacity));
    rootStyle.setProperty('--viewers-radius', `${Number(v.cardRadius) || 10}px`);
    rootStyle.setProperty('--viewers-text', v.textColor || '#f3f4f6');

    chrome.updateState(v.locked, settings.hotkey);
    render();
  }

  Promise.all([
    window.overlayAPI.getSettings(),
    window.overlayAPI.getViewers()
  ]).then(([initialSettings, initialViewers]) => {
    if (initialViewers) viewerState = initialViewers;
    if (initialSettings) applySettings(initialSettings);
  });

  window.overlayAPI.onSettingsChanged((next) => applySettings(next));
  window.overlayAPI.onViewersChanged((nextViewers) => {
    if (nextViewers) {
      viewerState = nextViewers;
      render();
    }
  });
})();
