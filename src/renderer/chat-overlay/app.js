(function () {
  'use strict';

  const container = document.getElementById('chat-container');
  const chrome = window.OverlayChrome.initOverlayChrome('chat', 'Chat Overlay');
  const chime = new window.SoundEngine.SilenceAwareChime(20);
  const ttsEngine = new window.TtsEngine.TtsQueue();
  const ttsCooldownState = { lastGlobalAt: 0, byUser: new Map() };

  let settings = window.OverlayDefaults.deepClone(window.OverlayDefaults.DEFAULT_SETTINGS);
  const activeMessages = []; // { el, timer }

  function hexToRgba(hex, opacity) {
    const clean = String(hex || '#0e1018').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const r = parseInt(full.slice(0, 2), 16) || 14;
    const g = parseInt(full.slice(2, 4), 16) || 16;
    const b = parseInt(full.slice(4, 6), 16) || 24;
    const a = Math.min(1, Math.max(0, Number(opacity) ?? 0.72));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  function applySettings(nextSettings) {
    settings = nextSettings;
    const c = settings.chatOverlay;
    const rootStyle = document.documentElement.style;

    rootStyle.setProperty('--chat-font', `${c.fontFamily || 'Segoe UI, system-ui, sans-serif'}, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji'`);
    rootStyle.setProperty('--chat-size', `${Number(c.fontSize) || 15}px`);
    rootStyle.setProperty('--chat-line-height', String(Number(c.lineHeight) || 1.4));
    rootStyle.setProperty('--chat-bg', hexToRgba(c.bgColor, c.bgOpacity));
    rootStyle.setProperty('--chat-radius', `${Number(c.cardRadius) || 10}px`);
    rootStyle.setProperty('--chat-text', c.textColor || '#f3f4f6');
    rootStyle.setProperty('--chat-accent', c.accentColor || '#7c5cff');

    container.className = [
      'chat-container',
      c.direction === 'top-down' ? 'dir-top-down' : 'dir-bottom-up',
      `style-${c.layoutStyle || 'cards'}`,
      `anim-${c.animation || 'slide'}`
    ].join(' ');

    chrome.updateState(c.locked, settings.hotkey);
    chime.setSilenceSeconds(settings.sound?.silenceSeconds ?? 20);
    if (!settings.tts?.enabled) {
      ttsEngine.clear();
    }
    trimOverflow();
  }

  function removeMessageRecord(record) {
    const idx = activeMessages.indexOf(record);
    if (idx !== -1) activeMessages.splice(idx, 1);
    if (record.timer) clearTimeout(record.timer);
    if (record.el.parentNode) record.el.remove();
  }

  function fadeOutRecord(record) {
    if (record.removed) return;
    record.removed = true;
    record.el.classList.add('fading-out');
    setTimeout(() => removeMessageRecord(record), 380);
  }

  function trimOverflow() {
    const max = Math.max(1, Number(settings.chatOverlay?.maxMessages) || 10);
    while (activeMessages.length > max) {
      const oldest = activeMessages.shift();
      if (oldest) {
        if (oldest.timer) clearTimeout(oldest.timer);
        if (oldest.el.parentNode) oldest.el.remove();
      }
    }
  }

  function formatTime(ts) {
    const d = new Date(ts || Date.now());
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function renderMessageContent(containerEl, msg) {
    const parts = Array.isArray(msg?.messageParts) && msg.messageParts.length > 0 ? msg.messageParts : null;
    if (!parts) {
      containerEl.textContent = msg?.message || '';
      return;
    }

    for (const part of parts) {
      if (!part) continue;
      if (part.type === 'emote' && typeof part.url === 'string' && /^https:\/\//i.test(part.url)) {
        const img = document.createElement('img');
        img.className = 'chat-emote';
        img.src = part.url;
        img.alt = String(part.name || 'emote');
        img.title = String(part.name || '');
        img.decoding = 'async';
        img.loading = 'lazy';
        img.addEventListener('error', () => {
          img.replaceWith(document.createTextNode(String(part.name || '')));
        });
        containerEl.appendChild(img);
      } else if (part.text) {
        containerEl.appendChild(document.createTextNode(String(part.text)));
      }
    }
  }

  function addChatMessage(msg) {
    if (!msg) return;
    const c = settings.chatOverlay;
    const platformColor = settings.icons?.[msg.platform]?.color || c.accentColor || '#7c5cff';

    const baseBadges = Array.isArray(msg.badges) ? [...msg.badges] : [];
    const isRegular = window.RegularsHelper.isRegularUser(msg, settings.regulars?.entries);
    if (isRegular && !baseBadges.includes('regular')) {
      baseBadges.push('regular');
    }
    const enrichedMsg = { ...msg, badges: baseBadges };

    const row = document.createElement('div');
    row.className = 'chat-msg entering';
    row.style.setProperty('--msg-platform-color', platformColor);

    const hl = window.RegularsHelper.resolveMessageHighlight(enrichedMsg, settings.regulars);
    if (hl.active) {
      row.classList.add('is-highlighted', `highlight-${hl.kind}`);
      row.style.setProperty('--highlight-bg', hexToRgba(hl.color, hl.opacity));
      row.style.setProperty('--highlight-border', hl.color);
    }

    const header = document.createElement('span');
    header.className = 'chat-header';

    if (c.showTimestamps) {
      const tsEl = document.createElement('span');
      tsEl.className = 'chat-ts';
      tsEl.textContent = formatTime(msg.timestamp);
      header.appendChild(tsEl);
    }

    if (c.showPlatformIcons) {
      const platIcon = window.IconRenderer.createIconElement(msg.platform, settings, c.iconSize);
      if (platIcon) header.appendChild(platIcon);
    }

    if (c.showBadges && enrichedMsg.badges.length > 0) {
      const badgeWrap = document.createElement('span');
      badgeWrap.className = 'chat-badges';
      for (const badgeKey of enrichedMsg.badges) {
        const badgeEl = window.IconRenderer.createIconElement(badgeKey, settings, c.iconSize);
        if (badgeEl) badgeWrap.appendChild(badgeEl);
      }
      if (badgeWrap.childElementCount > 0) {
        header.appendChild(badgeWrap);
      }
    }

    const userEl = document.createElement('span');
    userEl.className = 'chat-user';
    userEl.textContent = msg.displayName || msg.username || 'User';
    if (c.usePlatformUsernameColor) {
      userEl.style.color = msg.color || platformColor;
    } else {
      userEl.style.color = c.customUsernameColor || '#ffffff';
    }
    header.appendChild(userEl);

    if (msg.isPortrait) {
      const phoneIcon = window.IconRenderer.createIconElement('portrait', settings, c.iconSize);
      if (phoneIcon) {
        phoneIcon.classList.add('chat-portrait-icon');
        header.appendChild(phoneIcon);
      }
    }

    if (!msg.isAction) {
      const sep = document.createElement('span');
      sep.className = 'chat-sep';
      sep.textContent = ':';
      header.appendChild(sep);
    }

    const textEl = document.createElement('span');
    textEl.className = msg.isAction ? 'chat-text is-action' : 'chat-text';
    renderMessageContent(textEl, msg);

    row.appendChild(header);
    row.appendChild(textEl);

    if (c.direction === 'top-down') {
      container.prepend(row);
    } else {
      container.appendChild(row);
    }

    requestAnimationFrame(() => {
      row.classList.remove('entering');
    });

    const record = { el: row, timer: null, removed: false };
    const fadeSec = Number(c.fadeSeconds) || 0;
    if (fadeSec > 0) {
      record.timer = setTimeout(() => fadeOutRecord(record), fadeSec * 1000);
    }
    activeMessages.push(record);
    trimOverflow();

    // Play subtle chime if silence threshold was met
    if (settings.sound?.chatEnabled && chime.shouldPlay(Date.now())) {
      window.SoundEngine.playSound({
        preset: settings.sound.chatPreset,
        customDataUrl: settings.sound.chatCustomDataUrl,
        volume: settings.sound.chatVolume
      });
    }

    if (!msg.isPreview && settings.tts?.enabled) {
      const ttsResult = window.TtsEvaluator.evaluateTtsMessage(
        enrichedMsg,
        settings.tts,
        ttsCooldownState,
        Date.now()
      );
      if (ttsResult.speak) {
        ttsEngine.enqueue(ttsResult.text, settings.tts);
      }
    }
  }

  window.overlayAPI.getSettings().then((initial) => {
    if (initial) applySettings(initial);
  });

  window.overlayAPI.onSettingsChanged((next) => applySettings(next));
  window.overlayAPI.onChatMessage((msg) => addChatMessage(msg));
  window.overlayAPI.onTtsCommand((cmd) => {
    if (!cmd) return;
    if (cmd.action === 'skip') ttsEngine.skip();
    else if (cmd.action === 'clear') ttsEngine.clear();
    else if (cmd.action === 'test') ttsEngine.speakTest(settings.tts);
  });
})();
