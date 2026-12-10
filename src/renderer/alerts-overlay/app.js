(function () {
  'use strict';

  const container = document.getElementById('alerts-container');
  const chrome = window.OverlayChrome.initOverlayChrome('alerts', 'Alerts Overlay');

  let settings = window.OverlayDefaults.deepClone(window.OverlayDefaults.DEFAULT_SETTINGS);
  const queue = [];
  let visibleCount = 0;

  function hexToRgba(hex, opacity) {
    const clean = String(hex || '#11131d').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const r = parseInt(full.slice(0, 2), 16) || 17;
    const g = parseInt(full.slice(2, 4), 16) || 19;
    const b = parseInt(full.slice(4, 6), 16) || 29;
    const a = Math.min(1, Math.max(0, Number(opacity) ?? 0.88));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  function applySettings(nextSettings) {
    settings = nextSettings;
    const a = settings.alertsOverlay;
    const rootStyle = document.documentElement.style;

    rootStyle.setProperty('--alert-size', `${Number(a.fontSize) || 15}px`);
    rootStyle.setProperty('--alert-bg', hexToRgba(a.bgColor, a.bgOpacity));
    rootStyle.setProperty('--alert-radius', `${Number(a.cardRadius) || 12}px`);

    container.className = [
      'alerts-container',
      a.alignment === 'bottom' ? 'align-bottom' : 'align-top',
      `anim-${a.animation || 'slide'}`
    ].join(' ');

    chrome.updateState(a.locked, settings.hotkey);
    pumpQueue();
  }

  function pumpQueue() {
    const maxVisible = Math.max(1, Number(settings.alertsOverlay?.maxVisible) || 3);
    while (visibleCount < maxVisible && queue.length > 0) {
      const evt = queue.shift();
      renderAlert(evt);
    }
  }

  function renderAlert(evt) {
    const a = settings.alertsOverlay;
    const eventCfg = a.events?.[evt.type] || { enabled: true, color: '#22c55e', label: evt.type };
    if (eventCfg.enabled === false) {
      pumpQueue();
      return;
    }

    visibleCount += 1;
    const durationSec = Math.max(2, Number(a.durationSeconds) || 6);

    const card = document.createElement('div');
    card.className = 'alert-card entering';
    card.style.setProperty('--event-color', eventCfg.color || '#22c55e');
    card.style.setProperty('--alert-duration', `${durationSec}s`);

    const top = document.createElement('div');
    top.className = 'alert-top';

    const platIcon = window.IconRenderer.createIconElement(evt.platform, settings, 18);
    if (platIcon) top.appendChild(platIcon);

    const tag = document.createElement('span');
    tag.className = 'alert-badge-tag';
    tag.textContent = eventCfg.label || evt.type;
    top.appendChild(tag);
    card.appendChild(top);

    const body = document.createElement('div');
    body.className = 'alert-body';

    const user = document.createElement('span');
    user.className = 'alert-user';
    user.textContent = evt.displayName || evt.username || 'Viewer';
    body.appendChild(user);

    if (evt.isPortrait) {
      const phoneIcon = window.IconRenderer.createIconElement('portrait', settings, 16);
      if (phoneIcon) body.appendChild(phoneIcon);
    }

    if (evt.detail) {
      const detail = document.createElement('span');
      detail.className = 'alert-detail';
      detail.textContent = evt.detail;
      body.appendChild(detail);
    }
    card.appendChild(body);

    if (evt.message) {
      const msg = document.createElement('div');
      msg.className = 'alert-message';
      msg.textContent = evt.message;
      card.appendChild(msg);
    }

    const progress = document.createElement('div');
    progress.className = 'alert-progress';
    card.appendChild(progress);

    if (a.alignment === 'bottom') {
      container.appendChild(card);
    } else {
      container.prepend(card);
    }

    requestAnimationFrame(() => card.classList.remove('entering'));

    if (settings.sound?.alertEnabled) {
      window.SoundEngine.playSound({
        preset: settings.sound.alertPreset,
        customDataUrl: settings.sound.alertCustomDataUrl,
        volume: settings.sound.alertVolume
      });
    }

    setTimeout(() => {
      card.classList.add('leaving');
      setTimeout(() => {
        if (card.parentNode) card.remove();
        visibleCount = Math.max(0, visibleCount - 1);
        pumpQueue();
      }, 360);
    }, durationSec * 1000);
  }

  function enqueueAlert(evt) {
    if (!evt) return;
    const eventCfg = settings.alertsOverlay?.events?.[evt.type];
    if (eventCfg && eventCfg.enabled === false) return;
    queue.push(evt);
    pumpQueue();
  }

  window.overlayAPI.getSettings().then((initial) => {
    if (initial) applySettings(initial);
  });

  window.overlayAPI.onSettingsChanged((next) => applySettings(next));
  window.overlayAPI.onAlertEvent((evt) => enqueueAlert(evt));
})();
