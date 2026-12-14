(function () {
  'use strict';

  const { DEFAULT_ICONS } = window.OverlayDefaults;
  let settings = window.OverlayDefaults.deepClone(window.OverlayDefaults.DEFAULT_SETTINGS);
  let connectorState = { statuses: {}, logs: [] };
  let leaderboard = [];
  let viewerState = { platforms: {}, total: 0 };
  let sillyRewardsStatus = {
    running: false,
    mode: 'disconnected',
    port: 8765,
    url: 'http://localhost:8765',
    message: 'Not Launched — Twitch Silly Rewards not detected'
  };

  const PLATFORM_META = [
    {
      id: 'twitch',
      name: 'Twitch',
      placeholder: 'Enter Twitch username',
      note: 'Connects anonymously via Twitch IRC. Supports chat, badges, bits, subs, gift subs, and raids.'
    },
    {
      id: 'kick',
      name: 'Kick',
      placeholder: 'Enter Kick channel slug',
      note: 'Keyless connection via Kick channel lookup and Pusher WebSocket. Supports chat, subs, gifted subs, follows, and hosts.'
    },
    {
      id: 'youtube',
      name: 'YouTube',
      placeholder: '@handle, channel ID, or live URL',
      note: 'Keyless live chat polling across multiple concurrent streams (e.g., Landscape + Portrait dual streams). Adds a phone icon on streams titled "Portrait".'
    },
    {
      id: 'tiktok',
      name: 'TikTok',
      placeholder: 'Enter TikTok @username',
      note: 'Keyless TikTok LIVE listener while stream is active. Supports chat, gifts, follows, and subscriptions.'
    }
  ];

  const TTS_ROLE_META = [
    { id: 'everyone', label: 'Everyone' },
    { id: 'follower', label: 'Followers' },
    { id: 'sub', label: 'Subscribers' },
    { id: 'vip', label: 'VIPs' },
    { id: 'mod', label: 'Moderators' },
    { id: 'broadcaster', label: 'Broadcaster' },
    { id: 'founder', label: 'Founders' },
    { id: 'top_donator', label: 'Top Donators' },
    { id: 'regular', label: 'Regulars' },
    { id: 'verified', label: 'Verified' }
  ];

  // Tab navigation
  document.getElementById('nav-list').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-btn');
    if (!btn) return;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('active');
  });

  function patchSettings(patch) {
    return window.overlayAPI.updateSettings(patch);
  }

  function renderPlatforms() {
    const grid = document.getElementById('platform-grid');
    grid.innerHTML = '';

    for (const meta of PLATFORM_META) {
      const cfg = settings.platforms?.[meta.id] || { enabled: false, username: '' };
      const st = connectorState.statuses?.[meta.id] || { state: 'idle', message: 'Disabled' };

      const card = document.createElement('div');
      card.className = 'card';

      const head = document.createElement('div');
      head.className = 'platform-card-head';

      const title = document.createElement('div');
      title.className = 'platform-title';
      const iconEl = window.IconRenderer.createIconElement(meta.id, settings, 22);
      if (iconEl) title.appendChild(iconEl);
      const nameSpan = document.createElement('span');
      nameSpan.textContent = meta.name;
      title.appendChild(nameSpan);

      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.className = 'toggle';
      toggle.checked = Boolean(cfg.enabled);
      toggle.addEventListener('change', () => {
        patchSettings({ platforms: { [meta.id]: { enabled: toggle.checked } } });
      });

      head.appendChild(title);
      head.appendChild(toggle);
      card.appendChild(head);

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'input';
      input.placeholder = meta.placeholder;
      input.value = cfg.username || '';

      let debounceTimer = null;
      const commitUsername = () => {
        clearTimeout(debounceTimer);
        patchSettings({ platforms: { [meta.id]: { username: input.value.trim() } } });
      };
      input.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(commitUsername, 500);
      });
      input.addEventListener('blur', commitUsername);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') commitUsername();
      });

      card.appendChild(input);

      if (meta.id === 'youtube') {
        const pollWrap = document.createElement('div');
        pollWrap.className = 'field-col';
        pollWrap.style.marginTop = '10px';
        pollWrap.style.marginBottom = '4px';

        const pollMs = Math.max(500, Math.min(5000, Number(cfg.pollIntervalMs) || 1000));
        const pollLabel = document.createElement('label');
        const pollStrong = document.createElement('strong');
        pollStrong.textContent = `${(pollMs / 1000).toFixed(2).replace(/\.00$/, '.0')}s`;
        pollLabel.textContent = 'YouTube Poll Speed: ';
        pollLabel.appendChild(pollStrong);

        const pollRange = document.createElement('input');
        pollRange.type = 'range';
        pollRange.min = '500';
        pollRange.max = '5000';
        pollRange.step = '250';
        pollRange.value = String(pollMs);
        pollRange.addEventListener('input', () => {
          const val = Number(pollRange.value);
          pollStrong.textContent = `${(val / 1000).toFixed(2).replace(/\.00$/, '.0')}s`;
          patchSettings({ platforms: { youtube: { pollIntervalMs: val } } });
        });

        pollWrap.appendChild(pollLabel);
        pollWrap.appendChild(pollRange);
        card.appendChild(pollWrap);
      }

      const help = document.createElement('div');
      help.className = 'help-text';
      help.style.marginTop = '8px';
      help.textContent = meta.note;
      card.appendChild(help);

      const statusPill = document.createElement('div');
      statusPill.className = `status-pill status-${st.state || 'idle'}`;
      statusPill.dataset.platformStatus = meta.id;
      const dot = document.createElement('span');
      dot.className = 'status-dot';
      const msg = document.createElement('span');
      msg.textContent = st.message || 'Idle';
      statusPill.appendChild(dot);
      statusPill.appendChild(msg);
      card.appendChild(statusPill);

      grid.appendChild(card);
    }
  }

  function updatePlatformStatusesOnly() {
    for (const meta of PLATFORM_META) {
      const pill = document.querySelector(`[data-platform-status="${meta.id}"]`);
      if (!pill) continue;
      const st = connectorState.statuses?.[meta.id] || { state: 'idle', message: 'Disabled' };
      pill.className = `status-pill status-${st.state || 'idle'}`;
      const spans = pill.querySelectorAll('span');
      if (spans[1]) spans[1].textContent = st.message || 'Idle';
    }
  }

  function populateSoundPresets() {
    const chatSel = document.getElementById('sound-chat-preset');
    chatSel.innerHTML = '';
    for (const p of window.SoundEngine.CHAT_PRESETS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      chatSel.appendChild(opt);
    }

    const alertSel = document.getElementById('sound-alert-preset');
    alertSel.innerHTML = '';
    for (const p of window.SoundEngine.ALERT_PRESETS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      alertSel.appendChild(opt);
    }

    const cpSel = document.getElementById('cp-sound-preset');
    if (cpSel) {
      cpSel.innerHTML = '';
      for (const p of window.SoundEngine.ALERT_PRESETS) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.label;
        cpSel.appendChild(opt);
      }
    }
  }

  function renderIconsGrid() {
    const grid = document.getElementById('icons-grid');
    grid.innerHTML = '';

    for (const [key, meta] of Object.entries(DEFAULT_ICONS)) {
      const cfg = settings.icons?.[key] || { enabled: true, color: meta.defaultColor, customDataUrl: '' };

      const card = document.createElement('div');
      card.className = 'icon-card';

      const top = document.createElement('div');
      top.className = 'icon-card-top';

      const previewWrap = document.createElement('div');
      previewWrap.className = 'icon-preview-wrap';
      const previewIcon = window.IconRenderer.createIconElement(
        key,
        { ...settings, icons: { ...settings.icons, [key]: { ...cfg, enabled: true } } },
        24
      );
      if (previewIcon) previewWrap.appendChild(previewIcon);
      const label = document.createElement('span');
      label.textContent = `${meta.label} (${meta.category})`;
      previewWrap.appendChild(label);

      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.className = 'toggle';
      toggle.checked = cfg.enabled !== false;
      toggle.addEventListener('change', () => {
        patchSettings({ icons: { [key]: { enabled: toggle.checked } } });
      });

      top.appendChild(previewWrap);
      top.appendChild(toggle);
      card.appendChild(top);

      const actions = document.createElement('div');
      actions.className = 'icon-actions';

      const color = document.createElement('input');
      color.type = 'color';
      color.className = 'color-picker';
      color.value = cfg.color || meta.defaultColor;
      color.addEventListener('change', () => {
        patchSettings({ icons: { [key]: { color: color.value } } });
      });

      const uploadLabel = document.createElement('label');
      uploadLabel.className = 'upload-label';
      uploadLabel.textContent = cfg.customDataUrl ? 'Replace Icon' : 'Upload Icon';
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/png,image/svg+xml,image/gif,image/webp';
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        if (file.size > 512 * 1024) {
          alert('Custom icon must be under 512 KB.');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          patchSettings({ icons: { [key]: { customDataUrl: String(reader.result || '') } } });
        };
        reader.readAsDataURL(file);
      });
      uploadLabel.appendChild(fileInput);

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-ghost btn-sm';
      resetBtn.textContent = 'Reset';
      resetBtn.addEventListener('click', () => {
        patchSettings({ icons: { [key]: { enabled: true, color: meta.defaultColor, customDataUrl: '' } } });
      });

      actions.appendChild(color);
      actions.appendChild(uploadLabel);
      actions.appendChild(resetBtn);
      card.appendChild(actions);

      grid.appendChild(card);
    }
  }

  function renderAlertEvents() {
    const list = document.getElementById('alert-events-list');
    list.innerHTML = '';

    const eventMeta = [
      { id: 'follow', title: 'Follower' },
      { id: 'sub', title: 'Subscriber' },
      { id: 'gift_sub', title: 'Gifted Subs' },
      { id: 'donation', title: 'Bits / SuperChat / Gift' },
      { id: 'raid', title: 'Raid / Host' }
    ];

    for (const meta of eventMeta) {
      const cfg = settings.alertsOverlay?.events?.[meta.id] || { enabled: true, color: '#22c55e', label: meta.title };

      const row = document.createElement('div');
      row.className = 'alert-event-row';

      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.className = 'toggle';
      toggle.checked = cfg.enabled !== false;
      toggle.addEventListener('change', () => {
        patchSettings({ alertsOverlay: { events: { [meta.id]: { enabled: toggle.checked } } } });
      });

      const title = document.createElement('span');
      title.textContent = meta.title;

      const labelInput = document.createElement('input');
      labelInput.type = 'text';
      labelInput.className = 'input';
      labelInput.value = cfg.label || meta.title;
      labelInput.addEventListener('change', () => {
        patchSettings({ alertsOverlay: { events: { [meta.id]: { label: labelInput.value } } } });
      });

      const colorInput = document.createElement('input');
      colorInput.type = 'color';
      colorInput.className = 'color-picker';
      colorInput.value = cfg.color || '#22c55e';
      colorInput.addEventListener('change', () => {
        patchSettings({ alertsOverlay: { events: { [meta.id]: { color: colorInput.value } } } });
      });

      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'btn btn-secondary btn-sm';
      testBtn.textContent = 'Test';
      testBtn.addEventListener('click', () => {
        window.overlayAPI.sendTestAlert(meta.id);
      });

      row.appendChild(toggle);
      row.appendChild(title);
      row.appendChild(labelInput);
      row.appendChild(colorInput);
      row.appendChild(testBtn);
      list.appendChild(row);
    }
  }

  function renderLeaderboard() {
    const el = document.getElementById('leaderboard-list');
    el.innerHTML = '';
    if (!leaderboard || leaderboard.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No session contributions recorded yet.';
      el.appendChild(empty);
      return;
    }

    leaderboard.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'leader-row';

      const left = document.createElement('span');
      left.textContent = `#${idx + 1} [${item.platform.toUpperCase()}] ${item.displayName}`;

      const right = document.createElement('strong');
      right.textContent = `${item.total} pts (${item.count}x)`;

      row.appendChild(left);
      row.appendChild(right);
      el.appendChild(row);
    });
  }

  function renderLogs() {
    const el = document.getElementById('connection-log');
    el.innerHTML = '';
    const logs = connectorState.logs || [];
    if (logs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No connection events yet. Enable a platform in Connections to begin.';
      el.appendChild(empty);
      return;
    }

    for (const entry of logs) {
      const row = document.createElement('div');
      row.className = 'log-row';

      const meta = document.createElement('div');
      meta.className = 'log-meta';
      const timeStr = new Date(entry.timestamp).toLocaleTimeString();
      meta.textContent = `${timeStr} • ${String(entry.platform).toUpperCase()} • ${entry.state}`;

      const msg = document.createElement('div');
      msg.textContent = entry.message;

      row.appendChild(meta);
      row.appendChild(msg);
      el.appendChild(row);
    }
  }

  function syncFormValues() {
    const c = settings.chatOverlay;
    const s = settings.sound;
    const a = settings.alertsOverlay;

    document.getElementById('sidebar-hotkey').textContent = (settings.hotkey || 'CommandOrControl+Shift+L')
      .replace('CommandOrControl', 'Ctrl');

    document.getElementById('chat-enabled').checked = Boolean(c.enabled);
    document.getElementById('chat-locked').checked = Boolean(c.locked);
    document.getElementById('global-hotkey').value = settings.hotkey || '';

    document.getElementById('chat-max-messages').value = c.maxMessages;
    document.getElementById('val-max-messages').textContent = String(c.maxMessages);

    document.getElementById('chat-fade-seconds').value = c.fadeSeconds;
    document.getElementById('val-fade-seconds').textContent = c.fadeSeconds === 0 ? 'Never' : `${c.fadeSeconds}s`;

    document.getElementById('chat-direction').value = c.direction;
    document.getElementById('chat-layout-style').value = c.layoutStyle;
    document.getElementById('chat-animation').value = c.animation;
    document.getElementById('chat-font-family').value = c.fontFamily;

    document.getElementById('chat-font-size').value = c.fontSize;
    document.getElementById('val-font-size').textContent = `${c.fontSize}px`;

    document.getElementById('chat-line-height').value = c.lineHeight;
    document.getElementById('val-line-height').textContent = String(c.lineHeight);

    document.getElementById('chat-show-platform').checked = Boolean(c.showPlatformIcons);
    document.getElementById('chat-show-badges').checked = Boolean(c.showBadges);
    document.getElementById('chat-show-timestamps').checked = Boolean(c.showTimestamps);

    document.getElementById('chat-bg-color').value = c.bgColor;
    document.getElementById('chat-bg-opacity').value = c.bgOpacity;
    document.getElementById('val-bg-opacity').textContent = `${Math.round(c.bgOpacity * 100)}%`;

    document.getElementById('chat-card-radius').value = c.cardRadius;
    document.getElementById('val-card-radius').textContent = `${c.cardRadius}px`;

    document.getElementById('chat-text-color').value = c.textColor;
    document.getElementById('chat-accent-color').value = c.accentColor;
    document.getElementById('chat-use-platform-color').checked = Boolean(c.usePlatformUsernameColor);
    document.getElementById('chat-custom-username-color').value = c.customUsernameColor;

    document.getElementById('icon-size').value = c.iconSize;
    document.getElementById('val-icon-size').textContent = `${c.iconSize}px`;

    // Sound
    document.getElementById('sound-chat-enabled').checked = Boolean(s.chatEnabled);
    document.getElementById('sound-silence-seconds').value = s.silenceSeconds;
    document.getElementById('val-silence-seconds').textContent = `${s.silenceSeconds}s`;
    document.getElementById('sound-chat-preset').value = s.chatPreset;
    document.getElementById('sound-chat-volume').value = s.chatVolume;
    document.getElementById('val-chat-volume').textContent = `${Math.round(s.chatVolume * 100)}%`;
    document.getElementById('chat-audio-status').textContent = s.chatCustomDataUrl
      ? 'Custom audio file loaded'
      : 'Using built-in preset';

    document.getElementById('sound-alert-enabled').checked = Boolean(s.alertEnabled);
    document.getElementById('sound-alert-preset').value = s.alertPreset;
    document.getElementById('sound-alert-volume').value = s.alertVolume;
    document.getElementById('val-alert-volume').textContent = `${Math.round(s.alertVolume * 100)}%`;
    document.getElementById('alert-audio-status').textContent = s.alertCustomDataUrl
      ? 'Custom audio file loaded'
      : 'Using built-in preset';

    // Alerts
    document.getElementById('alerts-enabled').checked = Boolean(a.enabled);
    document.getElementById('alerts-locked').checked = Boolean(a.locked);
    document.getElementById('alerts-duration').value = a.durationSeconds;
    document.getElementById('val-alerts-duration').textContent = `${a.durationSeconds}s`;
    document.getElementById('alerts-max-visible').value = a.maxVisible;
    document.getElementById('val-alerts-max').textContent = String(a.maxVisible);
    document.getElementById('alerts-alignment').value = a.alignment;
    document.getElementById('alerts-animation').value = a.animation;
    document.getElementById('alerts-font-size').value = a.fontSize;
    document.getElementById('val-alerts-font-size').textContent = `${a.fontSize}px`;
    document.getElementById('alerts-bg-color').value = a.bgColor;
    document.getElementById('alerts-bg-opacity').value = a.bgOpacity;
    document.getElementById('val-alerts-bg-opacity').textContent = `${Math.round(a.bgOpacity * 100)}%`;
    document.getElementById('alerts-card-radius').value = a.cardRadius;
    document.getElementById('val-alerts-radius').textContent = `${a.cardRadius}px`;

    const anyUnlocked = !c.locked || !a.locked || !settings.viewersOverlay?.locked;
    document.getElementById('btn-toggle-lock-all').textContent = anyUnlocked
      ? 'Lock Overlays (Click-Through)'
      : 'Unlock Overlays (Move / Resize)';

    // Viewer Count tab
    const v = settings.viewersOverlay || {};
    document.getElementById('viewers-enabled').checked = Boolean(v.enabled);
    document.getElementById('viewers-locked').checked = Boolean(v.locked);
    document.getElementById('viewers-layout').value = v.layout || 'horizontal';
    document.getElementById('viewers-show-total').checked = Boolean(v.showTotal);
    document.getElementById('viewers-show-zero').checked = Boolean(v.showZeroWhenOffline);
    document.getElementById('viewers-font-size').value = v.fontSize || 15;
    document.getElementById('val-viewers-font-size').textContent = `${v.fontSize || 15}px`;
    document.getElementById('viewers-icon-size').value = v.iconSize || 18;
    document.getElementById('val-viewers-icon-size').textContent = `${v.iconSize || 18}px`;
    document.getElementById('viewers-bg-color').value = v.bgColor || '#0e1018';
    document.getElementById('viewers-bg-opacity').value = v.bgOpacity ?? 0.78;
    document.getElementById('val-viewers-bg-opacity').textContent = `${Math.round((v.bgOpacity ?? 0.78) * 100)}%`;
    document.getElementById('viewers-card-radius').value = v.cardRadius ?? 10;
    document.getElementById('val-viewers-radius').textContent = `${v.cardRadius ?? 10}px`;
    document.getElementById('viewers-text-color').value = v.textColor || '#f3f4f6';

    // TTS Bot tab
    const t = settings.tts || {};
    document.getElementById('tts-enabled').checked = Boolean(t.enabled);
    for (const p of ['twitch', 'kick', 'youtube', 'tiktok']) {
      document.getElementById(`tts-plat-${p}`).checked = t.platforms?.[p] !== false;
    }
    document.getElementById('tts-voice').value = t.voiceName || '';
    document.getElementById('tts-volume').value = t.volume ?? 0.85;
    document.getElementById('val-tts-volume').textContent = `${Math.round((t.volume ?? 0.85) * 100)}%`;
    document.getElementById('tts-rate').value = t.rate ?? 1.0;
    document.getElementById('val-tts-rate').textContent = `${Number(t.rate ?? 1.0).toFixed(1)}x`;
    document.getElementById('tts-pitch').value = t.pitch ?? 1.0;
    document.getElementById('val-tts-pitch').textContent = Number(t.pitch ?? 1.0).toFixed(1);

    document.getElementById('tts-read-username').checked = Boolean(t.readUsername);
    document.getElementById('tts-template').value = t.usernameTemplate || '{user} says {message}';
    document.getElementById('tts-user-cd').value = t.userCooldownSeconds ?? 10;
    document.getElementById('val-tts-user-cd').textContent = `${t.userCooldownSeconds ?? 10}s`;
    document.getElementById('tts-global-cd').value = t.globalCooldownSeconds ?? 0;
    document.getElementById('val-tts-global-cd').textContent = `${t.globalCooldownSeconds ?? 0}s`;
    document.getElementById('tts-max-chars').value = t.maxChars ?? 240;
    document.getElementById('val-tts-max-chars').textContent = String(t.maxChars ?? 240);
    document.getElementById('tts-max-queue').value = t.maxQueueSize ?? 10;
    document.getElementById('val-tts-max-queue').textContent = String(t.maxQueueSize ?? 10);
    document.getElementById('tts-ignore-links').checked = Boolean(t.ignoreLinks);
    document.getElementById('tts-ignored-users').value = t.ignoredUsers || '';
    document.getElementById('tts-blocked-words').value = t.blockedWords || '';

    document.getElementById('tts-command-enabled').checked = Boolean(t.commandEnabled);
    document.getElementById('tts-command-prefix').value = t.commandPrefix || '!tts';
    document.getElementById('tts-auto-enabled').checked = Boolean(t.autoEnabled);
    document.getElementById('tts-ignore-other-cmds').checked = Boolean(t.ignoreOtherCommands);

    renderTtsRoleCheckboxes('tts-command-roles', 'commandRoles', t.commandRoles || {});
    renderTtsRoleCheckboxes('tts-auto-roles', 'autoRoles', t.autoRoles || {});

    // Regulars & VIP highlights
    const reg = settings.regulars || {};
    document.getElementById('regulars-highlight-enabled').checked = reg.highlightEnabled !== false;
    document.getElementById('regulars-highlight-color').value = reg.highlightColor || '#14b8a6';
    document.getElementById('regulars-highlight-opacity').value = reg.highlightOpacity ?? 0.24;
    document.getElementById('val-regulars-hl-opacity').textContent = `${Math.round((reg.highlightOpacity ?? 0.24) * 100)}%`;

    document.getElementById('vip-highlight-enabled').checked = Boolean(reg.vipHighlightEnabled);
    document.getElementById('vip-highlight-color').value = reg.vipHighlightColor || '#ec4899';
    document.getElementById('vip-highlight-opacity').value = reg.vipHighlightOpacity ?? 0.24;
    document.getElementById('val-vip-hl-opacity').textContent = `${Math.round((reg.vipHighlightOpacity ?? 0.24) * 100)}%`;

    // Channel Point Redemptions
    const cp = settings.channelPointRedemptions || {};
    document.getElementById('cp-port').value = Number(cp.port) || 0;
    const cpPoll = Math.max(500, Math.min(5000, Number(cp.pollIntervalMs) || 1000));
    document.getElementById('cp-poll-interval').value = cpPoll;
    document.getElementById('val-cp-poll').textContent = `${(cpPoll / 1000).toFixed(2).replace(/\.00$/, '.0')}s`;
    document.getElementById('cp-enabled').checked = cp.enabled !== false;
    document.getElementById('cp-label').value = cp.label || 'Channel Point Redemption';
    document.getElementById('cp-color').value = cp.color || '#9146ff';
    const cpDur = Number(cp.durationSeconds) || 0;
    document.getElementById('cp-duration').value = cpDur;
    document.getElementById('val-cp-duration').textContent = cpDur > 0 ? `${cpDur}s` : 'Inherit Alerts Window';
    document.getElementById('cp-show-title').checked = cp.showRewardTitle !== false;
    document.getElementById('cp-show-cost').checked = cp.showCost !== false;
    document.getElementById('cp-show-input').checked = cp.showUserInput !== false;
    document.getElementById('cp-play-sound').checked = cp.playSound !== false;
    document.getElementById('cp-use-custom-sound').checked = Boolean(cp.useCustomSound);
    document.getElementById('cp-sound-preset').value = cp.soundPreset || 'sparkle';
    const cpVol = cp.soundVolume ?? 0.45;
    document.getElementById('cp-sound-volume').value = cpVol;
    document.getElementById('val-cp-sound-volume').textContent = `${Math.round(cpVol * 100)}%`;
    document.getElementById('cp-audio-status').textContent = cp.soundCustomDataUrl
      ? 'Custom audio file loaded'
      : 'Using built-in preset';
  }

  function renderSillyRewardsStatus() {
    const pill = document.getElementById('cp-status-pill');
    const textEl = document.getElementById('cp-status-text');
    const endpointEl = document.getElementById('cp-status-endpoint');
    const modeEl = document.getElementById('cp-status-mode');
    if (!pill || !textEl || !endpointEl || !modeEl) return;

    const st = sillyRewardsStatus || {};
    let stateClass = 'status-idle';
    let modeText = 'Not Launched';
    if (st.running && st.mode === 'all-redemptions') {
      stateClass = 'status-connected';
      modeText = st.broadcasterLogin
        ? `All Redemptions (@${st.broadcasterLogin})`
        : 'All Redemptions (/api/redemptions)';
    } else if (st.running && st.mode === 'overlay-state-fallback') {
      stateClass = 'status-reconnecting';
      modeText = 'Fallback (/overlay/state — active effects only)';
    }

    pill.className = `status-pill ${stateClass}`;
    textEl.textContent = st.message || 'Not Launched — Twitch Silly Rewards not detected';
    endpointEl.textContent = st.url || `http://localhost:${st.port || 8765}`;
    modeEl.textContent = modeText;
  }

  function renderRegularsList() {
    const listEl = document.getElementById('regulars-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const entries = settings.regulars?.entries || [];
    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No regulars added yet.';
      listEl.appendChild(empty);
      return;
    }

    const platformLabels = [
      { id: 'twitch', label: 'Twitch' },
      { id: 'kick', label: 'Kick' },
      { id: 'youtube', label: 'YouTube' },
      { id: 'tiktok', label: 'TikTok' }
    ];

    entries.forEach((entry, index) => {
      const row = document.createElement('div');
      row.className = 'regular-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'regular-name';
      nameEl.textContent = entry.username;
      row.appendChild(nameEl);

      const platsWrap = document.createElement('div');
      platsWrap.className = 'regular-platforms';

      for (const p of platformLabels) {
        const active = Array.isArray(entry.platforms) && entry.platforms.includes(p.id);
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = active ? 'plat-toggle-chip active' : 'plat-toggle-chip';
        chip.textContent = p.label;
        chip.addEventListener('click', () => {
          const nextEntries = (settings.regulars?.entries || []).map((item, idx) => {
            if (idx !== index) return item;
            const current = new Set(item.platforms || []);
            if (current.has(p.id)) {
              if (current.size > 1) current.delete(p.id);
            } else {
              current.add(p.id);
            }
            return { ...item, platforms: Array.from(current) };
          });
          patchSettings({ regulars: { entries: nextEntries } });
        });
        platsWrap.appendChild(chip);
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-ghost btn-sm';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        const nextEntries = (settings.regulars?.entries || []).filter((_, idx) => idx !== index);
        patchSettings({ regulars: { entries: nextEntries } });
      });

      row.appendChild(platsWrap);
      row.appendChild(removeBtn);
      listEl.appendChild(row);
    });
  }

  function populateTtsVoices() {
    const sel = document.getElementById('tts-voice');
    if (!sel || !('speechSynthesis' in window)) return;
    const current = settings.tts?.voiceName || '';
    const voices = window.speechSynthesis.getVoices() || [];
    sel.innerHTML = '';

    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = 'System Default Voice';
    sel.appendChild(defOpt);

    for (const v of voices) {
      const opt = document.createElement('option');
      opt.value = v.name;
      opt.textContent = `${v.name} (${v.lang})`;
      sel.appendChild(opt);
    }
    sel.value = current;
  }

  function renderTtsRoleCheckboxes(containerId, settingsKey, roleMap) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = '';
    for (const role of TTS_ROLE_META) {
      const label = document.createElement('label');
      label.className = 'check-chip';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(roleMap[role.id]);
      cb.addEventListener('change', () => {
        patchSettings({ tts: { [settingsKey]: { [role.id]: cb.checked } } });
      });
      label.appendChild(cb);
      label.appendChild(document.createTextNode(role.label));
      el.appendChild(label);
    }
  }

  function renderViewersReadout() {
    const el = document.getElementById('viewers-live-readout');
    if (!el) return;
    el.innerHTML = '';

    const enabled = PLATFORM_META.filter((m) => {
      const cfg = settings.platforms?.[m.id];
      return Boolean(cfg?.enabled && String(cfg?.username || '').trim());
    });

    if (enabled.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No connected sources enabled yet.';
      el.appendChild(empty);
      return;
    }

    for (const meta of enabled) {
      const entry = viewerState.platforms?.[meta.id] || { viewers: null, live: false };
      const row = document.createElement('div');
      row.className = 'leader-row';

      const left = document.createElement('span');
      const streamNote = meta.id === 'youtube' && entry.streamCount > 1
        ? ` (${entry.streamCount} streams combined)`
        : '';
      left.textContent = `${meta.name}${streamNote}`;

      const right = document.createElement('strong');
      right.textContent = entry.live
        ? `${(entry.viewers || 0).toLocaleString()} watching`
        : 'Offline (0)';

      row.appendChild(left);
      row.appendChild(right);
      el.appendChild(row);
    }

    const totalRow = document.createElement('div');
    totalRow.className = 'leader-row';
    const totalLeft = document.createElement('strong');
    totalLeft.textContent = 'Combined Total';
    const totalRight = document.createElement('strong');
    totalRight.textContent = `${(viewerState.total || 0).toLocaleString()} watching`;
    totalRow.appendChild(totalLeft);
    totalRow.appendChild(totalRight);
    el.appendChild(totalRow);
  }

  function bindStaticControls() {
    document.getElementById('btn-toggle-lock-all').addEventListener('click', () => {
      window.overlayAPI.toggleLock('all');
    });

    document.getElementById('btn-quit-app').addEventListener('click', () => {
      window.overlayAPI.quitApp();
    });

    const checkUpdatesBtn = document.getElementById('btn-check-updates');
    const updateStatusEl = document.getElementById('update-status');
    checkUpdatesBtn.addEventListener('click', async () => {
      checkUpdatesBtn.disabled = true;
      updateStatusEl.hidden = false;
      updateStatusEl.textContent = 'Checking for updates...';
      try {
        const res = await window.overlayAPI.checkForUpdates();
        updateStatusEl.textContent = res?.message || 'Update check complete.';
      } catch (err) {
        updateStatusEl.textContent = err?.message || 'Unable to check for updates.';
      } finally {
        checkUpdatesBtn.disabled = false;
      }
    });

    document.getElementById('btn-report-issue').addEventListener('click', () => {
      window.overlayAPI.reportIssue();
    });

    document.getElementById('btn-reconnect-all').addEventListener('click', () => {
      window.overlayAPI.reconnectAll();
    });

    document.getElementById('btn-test-chat').addEventListener('click', () => {
      window.overlayAPI.sendTestChat();
    });

    document.getElementById('btn-reset-chat-bounds').addEventListener('click', () => {
      window.overlayAPI.resetBounds('chat');
    });

    document.getElementById('btn-reset-alerts-bounds').addEventListener('click', () => {
      window.overlayAPI.resetBounds('alerts');
    });

    document.getElementById('btn-reset-viewers-bounds').addEventListener('click', () => {
      window.overlayAPI.resetBounds('viewers');
    });

    document.getElementById('btn-reset-leaderboard').addEventListener('click', () => {
      window.overlayAPI.resetLeaderboard();
    });

    const bindCheckbox = (id, builder) => {
      document.getElementById(id).addEventListener('change', (e) => patchSettings(builder(e.target.checked)));
    };
    const bindValue = (id, eventName, builder) => {
      document.getElementById(id).addEventListener(eventName, (e) => patchSettings(builder(e.target.value)));
    };

    bindCheckbox('chat-enabled', (v) => ({ chatOverlay: { enabled: v } }));
    bindCheckbox('chat-locked', (v) => ({ chatOverlay: { locked: v } }));
    bindValue('global-hotkey', 'change', (v) => ({ hotkey: v.trim() }));

    bindValue('chat-max-messages', 'input', (v) => ({ chatOverlay: { maxMessages: Number(v) } }));
    bindValue('chat-fade-seconds', 'input', (v) => ({ chatOverlay: { fadeSeconds: Number(v) } }));
    bindValue('chat-direction', 'change', (v) => ({ chatOverlay: { direction: v } }));
    bindValue('chat-layout-style', 'change', (v) => ({ chatOverlay: { layoutStyle: v } }));
    bindValue('chat-animation', 'change', (v) => ({ chatOverlay: { animation: v } }));
    bindValue('chat-font-family', 'change', (v) => ({ chatOverlay: { fontFamily: v } }));
    bindValue('chat-font-size', 'input', (v) => ({ chatOverlay: { fontSize: Number(v) } }));
    bindValue('chat-line-height', 'input', (v) => ({ chatOverlay: { lineHeight: Number(v) } }));
    bindCheckbox('chat-show-platform', (v) => ({ chatOverlay: { showPlatformIcons: v } }));
    bindCheckbox('chat-show-badges', (v) => ({ chatOverlay: { showBadges: v } }));
    bindCheckbox('chat-show-timestamps', (v) => ({ chatOverlay: { showTimestamps: v } }));
    bindValue('chat-bg-color', 'change', (v) => ({ chatOverlay: { bgColor: v } }));
    bindValue('chat-bg-opacity', 'input', (v) => ({ chatOverlay: { bgOpacity: Number(v) } }));
    bindValue('chat-card-radius', 'input', (v) => ({ chatOverlay: { cardRadius: Number(v) } }));
    bindValue('chat-text-color', 'change', (v) => ({ chatOverlay: { textColor: v } }));
    bindValue('chat-accent-color', 'change', (v) => ({ chatOverlay: { accentColor: v } }));
    bindCheckbox('chat-use-platform-color', (v) => ({ chatOverlay: { usePlatformUsernameColor: v } }));
    bindValue('chat-custom-username-color', 'change', (v) => ({ chatOverlay: { customUsernameColor: v } }));

    bindValue('icon-size', 'input', (v) => ({ chatOverlay: { iconSize: Number(v) } }));

    // Sound controls
    bindCheckbox('sound-chat-enabled', (v) => ({ sound: { chatEnabled: v } }));
    bindValue('sound-silence-seconds', 'input', (v) => ({ sound: { silenceSeconds: Number(v) } }));
    bindValue('sound-chat-preset', 'change', (v) => ({ sound: { chatPreset: v } }));
    bindValue('sound-chat-volume', 'input', (v) => ({ sound: { chatVolume: Number(v) } }));

    bindCheckbox('sound-alert-enabled', (v) => ({ sound: { alertEnabled: v } }));
    bindValue('sound-alert-preset', 'change', (v) => ({ sound: { alertPreset: v } }));
    bindValue('sound-alert-volume', 'input', (v) => ({ sound: { alertVolume: Number(v) } }));

    const bindAudioUpload = (inputId, key) => {
      document.getElementById(inputId).addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 1536 * 1024) {
          alert('Custom audio file must be under 1.5 MB.');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          patchSettings({ sound: { [key]: String(reader.result || '') } });
        };
        reader.readAsDataURL(file);
      });
    };

    bindAudioUpload('sound-chat-file', 'chatCustomDataUrl');
    bindAudioUpload('sound-alert-file', 'alertCustomDataUrl');

    document.getElementById('btn-clear-chat-audio').addEventListener('click', () => {
      document.getElementById('sound-chat-file').value = '';
      patchSettings({ sound: { chatCustomDataUrl: '' } });
    });

    document.getElementById('btn-clear-alert-audio').addEventListener('click', () => {
      document.getElementById('sound-alert-file').value = '';
      patchSettings({ sound: { alertCustomDataUrl: '' } });
    });

    document.getElementById('btn-test-chat-sound').addEventListener('click', () => {
      window.SoundEngine.playSound({
        preset: settings.sound.chatPreset,
        customDataUrl: settings.sound.chatCustomDataUrl,
        volume: settings.sound.chatVolume
      });
    });

    document.getElementById('btn-test-alert-sound').addEventListener('click', () => {
      window.SoundEngine.playSound({
        preset: settings.sound.alertPreset,
        customDataUrl: settings.sound.alertCustomDataUrl,
        volume: settings.sound.alertVolume
      });
    });

    // Alerts window controls
    bindCheckbox('alerts-enabled', (v) => ({ alertsOverlay: { enabled: v } }));
    bindCheckbox('alerts-locked', (v) => ({ alertsOverlay: { locked: v } }));
    bindValue('alerts-duration', 'input', (v) => ({ alertsOverlay: { durationSeconds: Number(v) } }));
    bindValue('alerts-max-visible', 'input', (v) => ({ alertsOverlay: { maxVisible: Number(v) } }));
    bindValue('alerts-alignment', 'change', (v) => ({ alertsOverlay: { alignment: v } }));
    bindValue('alerts-animation', 'change', (v) => ({ alertsOverlay: { animation: v } }));
    bindValue('alerts-font-size', 'input', (v) => ({ alertsOverlay: { fontSize: Number(v) } }));
    bindValue('alerts-bg-color', 'change', (v) => ({ alertsOverlay: { bgColor: v } }));
    bindValue('alerts-bg-opacity', 'input', (v) => ({ alertsOverlay: { bgOpacity: Number(v) } }));
    bindValue('alerts-card-radius', 'input', (v) => ({ alertsOverlay: { cardRadius: Number(v) } }));

    // Viewer count controls
    bindCheckbox('viewers-enabled', (v) => ({ viewersOverlay: { enabled: v } }));
    bindCheckbox('viewers-locked', (v) => ({ viewersOverlay: { locked: v } }));
    bindValue('viewers-layout', 'change', (v) => ({ viewersOverlay: { layout: v } }));
    bindCheckbox('viewers-show-total', (v) => ({ viewersOverlay: { showTotal: v } }));
    bindCheckbox('viewers-show-zero', (v) => ({ viewersOverlay: { showZeroWhenOffline: v } }));
    bindValue('viewers-font-size', 'input', (v) => ({ viewersOverlay: { fontSize: Number(v) } }));
    bindValue('viewers-icon-size', 'input', (v) => ({ viewersOverlay: { iconSize: Number(v) } }));
    bindValue('viewers-bg-color', 'change', (v) => ({ viewersOverlay: { bgColor: v } }));
    bindValue('viewers-bg-opacity', 'input', (v) => ({ viewersOverlay: { bgOpacity: Number(v) } }));
    bindValue('viewers-card-radius', 'input', (v) => ({ viewersOverlay: { cardRadius: Number(v) } }));
    bindValue('viewers-text-color', 'change', (v) => ({ viewersOverlay: { textColor: v } }));

    // TTS Bot controls
    document.getElementById('btn-tts-test').addEventListener('click', () => window.overlayAPI.testTts());
    document.getElementById('btn-tts-skip').addEventListener('click', () => window.overlayAPI.skipTts());
    document.getElementById('btn-tts-clear').addEventListener('click', () => window.overlayAPI.clearTts());

    bindCheckbox('tts-enabled', (v) => ({ tts: { enabled: v } }));
    for (const p of ['twitch', 'kick', 'youtube', 'tiktok']) {
      bindCheckbox(`tts-plat-${p}`, (v) => ({ tts: { platforms: { [p]: v } } }));
    }
    bindValue('tts-voice', 'change', (v) => ({ tts: { voiceName: v } }));
    bindValue('tts-volume', 'input', (v) => ({ tts: { volume: Number(v) } }));
    bindValue('tts-rate', 'input', (v) => ({ tts: { rate: Number(v) } }));
    bindValue('tts-pitch', 'input', (v) => ({ tts: { pitch: Number(v) } }));

    bindCheckbox('tts-read-username', (v) => ({ tts: { readUsername: v } }));
    bindValue('tts-template', 'change', (v) => ({ tts: { usernameTemplate: v } }));
    bindValue('tts-user-cd', 'input', (v) => ({ tts: { userCooldownSeconds: Number(v) } }));
    bindValue('tts-global-cd', 'input', (v) => ({ tts: { globalCooldownSeconds: Number(v) } }));
    bindValue('tts-max-chars', 'input', (v) => ({ tts: { maxChars: Number(v) } }));
    bindValue('tts-max-queue', 'input', (v) => ({ tts: { maxQueueSize: Number(v) } }));
    bindCheckbox('tts-ignore-links', (v) => ({ tts: { ignoreLinks: v } }));
    bindValue('tts-ignored-users', 'change', (v) => ({ tts: { ignoredUsers: v } }));
    bindValue('tts-blocked-words', 'change', (v) => ({ tts: { blockedWords: v } }));

    bindCheckbox('tts-command-enabled', (v) => ({ tts: { commandEnabled: v } }));
    bindValue('tts-command-prefix', 'change', (v) => ({ tts: { commandPrefix: v.trim() || '!tts' } }));
    bindCheckbox('tts-auto-enabled', (v) => ({ tts: { autoEnabled: v } }));
    bindCheckbox('tts-ignore-other-cmds', (v) => ({ tts: { ignoreOtherCommands: v } }));

    // Regulars & VIP highlights
    bindCheckbox('regulars-highlight-enabled', (v) => ({ regulars: { highlightEnabled: v } }));
    bindValue('regulars-highlight-color', 'change', (v) => ({ regulars: { highlightColor: v } }));
    bindValue('regulars-highlight-opacity', 'input', (v) => ({ regulars: { highlightOpacity: Number(v) } }));

    bindCheckbox('vip-highlight-enabled', (v) => ({ regulars: { vipHighlightEnabled: v } }));
    bindValue('vip-highlight-color', 'change', (v) => ({ regulars: { vipHighlightColor: v } }));
    bindValue('vip-highlight-opacity', 'input', (v) => ({ regulars: { vipHighlightOpacity: Number(v) } }));

    const addRegularFromForm = () => {
      const input = document.getElementById('regular-username-input');
      const username = String(input.value || '').trim().replace(/^@+/, '');
      if (!username) return;

      const platforms = ['twitch', 'kick', 'youtube', 'tiktok'].filter(
        (p) => document.getElementById(`regular-plat-${p}`)?.checked
      );
      if (platforms.length === 0) {
        alert('Select at least one platform for this regular.');
        return;
      }

      const existing = [...(settings.regulars?.entries || [])];
      const norm = window.RegularsHelper.normalizeUsername(username);
      const matchIdx = existing.findIndex((e) => window.RegularsHelper.normalizeUsername(e.username) === norm);

      if (matchIdx !== -1) {
        const mergedPlats = Array.from(new Set([...(existing[matchIdx].platforms || []), ...platforms]));
        existing[matchIdx] = { ...existing[matchIdx], username, platforms: mergedPlats };
      } else {
        existing.push({
          id: `reg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          username,
          platforms
        });
      }

      input.value = '';
      patchSettings({ regulars: { entries: existing } });
    };

    document.getElementById('btn-add-regular').addEventListener('click', addRegularFromForm);
    document.getElementById('regular-username-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') addRegularFromForm();
    });

    // Channel Point Redemptions controls
    document.getElementById('btn-cp-refresh').addEventListener('click', async () => {
      const next = await window.overlayAPI.refreshSillyRewards();
      if (next) {
        sillyRewardsStatus = next;
        renderSillyRewardsStatus();
      }
    });
    document.getElementById('btn-cp-test').addEventListener('click', () => {
      window.overlayAPI.sendTestAlert('channel_points');
    });
    document.getElementById('btn-cp-open-repo').addEventListener('click', () => {
      window.overlayAPI.openSillyRewardsRepo();
    });

    document.getElementById('cp-port').addEventListener('change', (e) => {
      const parsed = Math.max(0, Math.min(65535, Math.round(Number(e.target.value) || 0)));
      e.target.value = parsed;
      patchSettings({ channelPointRedemptions: { port: parsed } });
    });
    bindValue('cp-poll-interval', 'input', (v) => ({ channelPointRedemptions: { pollIntervalMs: Number(v) } }));
    bindCheckbox('cp-enabled', (v) => ({ channelPointRedemptions: { enabled: v } }));
    bindValue('cp-label', 'change', (v) => ({ channelPointRedemptions: { label: v.trim() || 'Channel Point Redemption' } }));
    bindValue('cp-color', 'change', (v) => ({ channelPointRedemptions: { color: v } }));
    bindValue('cp-duration', 'input', (v) => ({ channelPointRedemptions: { durationSeconds: Number(v) } }));
    bindCheckbox('cp-show-title', (v) => ({ channelPointRedemptions: { showRewardTitle: v } }));
    bindCheckbox('cp-show-cost', (v) => ({ channelPointRedemptions: { showCost: v } }));
    bindCheckbox('cp-show-input', (v) => ({ channelPointRedemptions: { showUserInput: v } }));
    bindCheckbox('cp-play-sound', (v) => ({ channelPointRedemptions: { playSound: v } }));
    bindCheckbox('cp-use-custom-sound', (v) => ({ channelPointRedemptions: { useCustomSound: v } }));
    bindValue('cp-sound-preset', 'change', (v) => ({ channelPointRedemptions: { soundPreset: v } }));
    bindValue('cp-sound-volume', 'input', (v) => ({ channelPointRedemptions: { soundVolume: Number(v) } }));

    document.getElementById('cp-sound-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 1536 * 1024) {
        alert('Custom audio file must be under 1.5 MB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        patchSettings({ channelPointRedemptions: { soundCustomDataUrl: String(reader.result || ''), useCustomSound: true } });
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('btn-cp-clear-audio').addEventListener('click', () => {
      document.getElementById('cp-sound-file').value = '';
      patchSettings({ channelPointRedemptions: { soundCustomDataUrl: '' } });
    });

    document.getElementById('btn-cp-test-sound').addEventListener('click', () => {
      const cp = settings.channelPointRedemptions || {};
      const useDedicated = Boolean(cp.useCustomSound);
      window.SoundEngine.playSound({
        preset: useDedicated ? (cp.soundPreset || 'sparkle') : settings.sound.alertPreset,
        customDataUrl: useDedicated ? (cp.soundCustomDataUrl || '') : settings.sound.alertCustomDataUrl,
        volume: useDedicated ? (cp.soundVolume ?? 0.45) : settings.sound.alertVolume
      });
    });
  }

  async function init() {
    populateSoundPresets();
    populateTtsVoices();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', populateTtsVoices);
    }
    bindStaticControls();

    const [loadedSettings, statusState, board, viewers, version, cpStatus] = await Promise.all([
      window.overlayAPI.getSettings(),
      window.overlayAPI.getConnectorStatus(),
      window.overlayAPI.getLeaderboard(),
      window.overlayAPI.getViewers(),
      window.overlayAPI.getAppVersion(),
      window.overlayAPI.getSillyRewardsStatus()
    ]);

    if (version) {
      document.getElementById('app-version').textContent = `v${version}`;
    }

    settings = loadedSettings || settings;
    connectorState = statusState || connectorState;
    leaderboard = board || [];
    viewerState = viewers || viewerState;
    sillyRewardsStatus = cpStatus || sillyRewardsStatus;

    syncFormValues();
    renderPlatforms();
    renderIconsGrid();
    renderAlertEvents();
    renderLeaderboard();
    renderLogs();
    renderViewersReadout();
    renderRegularsList();
    renderSillyRewardsStatus();

    window.overlayAPI.onSettingsChanged((next) => {
      const iconsChanged = JSON.stringify(next.icons) !== JSON.stringify(settings.icons);
      const eventsChanged = JSON.stringify(next.alertsOverlay?.events) !== JSON.stringify(settings.alertsOverlay?.events);
      const platformsChanged = JSON.stringify(next.platforms) !== JSON.stringify(settings.platforms);
      const regularsChanged = JSON.stringify(next.regulars?.entries) !== JSON.stringify(settings.regulars?.entries);
      settings = next;
      syncFormValues();
      if (platformsChanged) {
        renderViewersReadout();
      }
      if (regularsChanged) {
        renderRegularsList();
      }
      if (iconsChanged) {
        renderPlatforms();
        renderIconsGrid();
      }
      if (eventsChanged) {
        renderAlertEvents();
      }
    });

    window.overlayAPI.onStatusChanged((nextState) => {
      connectorState = nextState || connectorState;
      updatePlatformStatusesOnly();
      renderLogs();
    });

    window.overlayAPI.onLeaderboardChanged((nextBoard) => {
      leaderboard = nextBoard || [];
      renderLeaderboard();
    });

    window.overlayAPI.onViewersChanged((nextViewers) => {
      viewerState = nextViewers || viewerState;
      renderViewersReadout();
    });

    window.overlayAPI.onSillyRewardsStatus((nextStatus) => {
      sillyRewardsStatus = nextStatus || sillyRewardsStatus;
      renderSillyRewardsStatus();
    });
  }

  init();
})();
