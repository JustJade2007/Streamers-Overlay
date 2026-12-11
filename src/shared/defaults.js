'use strict';

/**
 * Default inline SVG icon templates (viewBox="0 0 24 24"), default settings,
 * and safe deep-merge helper. All platform usernames default to empty strings.
 */

const DEFAULT_ICONS = {
  // Platforms
  twitch: {
    label: 'Twitch',
    category: 'platform',
    defaultColor: '#9146ff',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.2 2L2 5.6v14.8h5.2V23l3.1-2.6h4.5L22 13.2V2H4.2zm15.8 10.3l-3.3 3.3h-4.6l-2.9 2.5v-2.5H5.5V4h14.5v8.3zM15.8 7.2v4.9h1.8V7.2h-1.8zm-4.9 0v4.9h1.8V7.2h-1.8z"/></svg>'
  },
  kick: {
    label: 'Kick',
    category: 'platform',
    defaultColor: '#53fc18',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 3h5.2v6.1L14.6 3H20l-6.2 7.2L20.4 21h-5.6l-5.6-6.9V21H4V3z"/></svg>'
  },
  youtube: {
    label: 'YouTube',
    category: 'platform',
    defaultColor: '#ff2b2b',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M22.5 7.2a2.9 2.9 0 0 0-2-2C18.7 4.7 12 4.7 12 4.7s-6.7 0-8.5.5a2.9 2.9 0 0 0-2 2C1 9 1 12 1 12s0 3 .5 4.8a2.9 2.9 0 0 0 2 2c1.8.5 8.5.5 8.5.5s6.7 0 8.5-.5a2.9 2.9 0 0 0 2-2C23 15 23 12 23 12s0-3-.5-4.8zM9.8 15.2V8.8l5.6 3.2-5.6 3.2z"/></svg>'
  },
  tiktok: {
    label: 'TikTok',
    category: 'platform',
    defaultColor: '#ff0050',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 2h-3.2v12.8a2.8 2.8 0 1 1-2.8-2.8c.3 0 .6.1.9.2V8.8a6.1 6.1 0 1 0 5.1 6V8.6a7.3 7.3 0 0 0 4.4 1.5V6.8A4.4 4.4 0 0 1 16.6 2z"/></svg>'
  },

  // Role & Status Badges
  broadcaster: {
    label: 'Broadcaster',
    category: 'badge',
    defaultColor: '#ef4444',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z"/></svg>'
  },
  mod: {
    label: 'Moderator',
    category: 'badge',
    defaultColor: '#22c55e',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.8 4.2l-2.1 5.9-2.8-2.8-6.7 6.7 2.2 2.2-1.4 1.4-2.2-2.2-2.6 2.6a1 1 0 0 1-1.4-1.4l2.6-2.6-2.2-2.2 1.4-1.4 2.2 2.2 6.7-6.7-2.8-2.8 5.9-2.1z"/></svg>'
  },
  vip: {
    label: 'VIP',
    category: 'badge',
    defaultColor: '#ec4899',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4.5 9.5 12 22l7.5-12.5L12 2zm0 3.4l4.1 4.1L12 16.4 7.9 9.5 12 5.4z"/></svg>'
  },
  sub: {
    label: 'Subscriber / Member',
    category: 'badge',
    defaultColor: '#a855f7',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.9 6.1 6.7.9-4.9 4.7 1.2 6.7L12 17.2l-5.9 3.2 1.2-6.7L2.4 9l6.7-.9L12 2z"/></svg>'
  },
  founder: {
    label: 'Founder',
    category: 'badge',
    defaultColor: '#f97316',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 18h18v2H3v-2zm0-2l2-9 5 4 2-6 2 6 5-4 2 9H3z"/></svg>'
  },
  top_donator: {
    label: 'Top Donator',
    category: 'badge',
    defaultColor: '#f59e0b',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 4V2H6v2H2v4c0 2.5 1.8 4.6 4.2 5 .8 1.6 2.3 2.8 4.3 3.1V19H7v2h10v-2h-3.5v-2.9c2-.3 3.5-1.5 4.3-3.1C20.2 12.6 22 10.5 22 8V4h-4zM4 8V6h2v4.8C4.8 10.3 4 9.2 4 8zm16 0c0 1.2-.8 2.3-2 2.8V6h2v2z"/></svg>'
  },
  verified: {
    label: 'Verified',
    category: 'badge',
    defaultColor: '#38bdf8',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.4 2.1 3.2-.3 1 3 2.8 1.5-.8 3.1.8 3.1-2.8 1.5-1 3-3.2-.3L12 22l-2.4-2.1-3.2.3-1-3-2.8-1.5.8-3.1-.8-3.1 2.8-1.5 1-3 3.2.3L12 2zm-1.2 13.4l5.4-5.4-1.4-1.4-4 4-1.9-1.9-1.4 1.4 3.3 3.3z"/></svg>'
  },
  portrait: {
    label: 'Portrait Stream',
    category: 'badge',
    defaultColor: '#38bdf8',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 3v12h8V5H8zm4 14a1.1 1.1 0 1 0 0 2.2A1.1 1.1 0 0 0 12 19z"/></svg>'
  },
  regular: {
    label: 'Regular',
    category: 'badge',
    defaultColor: '#14b8a6',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l7 3v6c0 5-3 9.4-7 11-4-1.6-7-6-7-11V5l7-3zm0 5.4c-.9-.9-2.4-.9-3.3 0-.9.9-.9 2.4 0 3.3L12 14l3.3-3.3c.9-.9.9-2.4 0-3.3-.9-.9-2.4-.9-3.3 0z"/></svg>'
  }
};

function buildDefaultIconSettings() {
  const icons = {};
  for (const [key, meta] of Object.entries(DEFAULT_ICONS)) {
    icons[key] = {
      enabled: true,
      color: meta.defaultColor,
      customDataUrl: ''
    };
  }
  return icons;
}

const DEFAULT_SETTINGS = {
  platforms: {
    twitch: { enabled: false, username: '', usernames: [] },
    kick: { enabled: false, username: '', usernames: [] },
    youtube: { enabled: false, username: '', usernames: [], pollIntervalMs: 1000 },
    tiktok: { enabled: false, username: '', usernames: [] }
  },
  hotkey: 'CommandOrControl+Shift+L',
  chatOverlay: {
    enabled: true,
    locked: true,
    bounds: { x: 40, y: 200, width: 420, height: 540 },
    maxMessages: 10,
    fadeSeconds: 30,
    direction: 'bottom-up',
    layoutStyle: 'cards',
    animation: 'slide',
    fontFamily: 'Segoe UI, system-ui, sans-serif',
    fontSize: 15,
    lineHeight: 1.4,
    bgColor: '#0e1018',
    bgOpacity: 0.72,
    cardRadius: 10,
    textColor: '#f3f4f6',
    accentColor: '#7c5cff',
    usePlatformUsernameColor: true,
    customUsernameColor: '#ffffff',
    showTimestamps: false,
    showPlatformIcons: true,
    showBadges: true,
    iconSize: 18
  },
  icons: buildDefaultIconSettings(),
  sound: {
    chatEnabled: true,
    silenceSeconds: 20,
    chatPreset: 'soft-chime',
    chatCustomDataUrl: '',
    chatVolume: 0.35,
    alertEnabled: true,
    alertPreset: 'sparkle',
    alertCustomDataUrl: '',
    alertVolume: 0.45
  },
  alertsOverlay: {
    enabled: true,
    locked: true,
    bounds: { x: 500, y: 40, width: 420, height: 260 },
    durationSeconds: 6,
    maxVisible: 3,
    alignment: 'top',
    fontSize: 15,
    bgColor: '#11131d',
    bgOpacity: 0.88,
    cardRadius: 12,
    animation: 'slide',
    events: {
      follow: { enabled: true, color: '#22c55e', label: 'New Follower' },
      sub: { enabled: true, color: '#a855f7', label: 'New Subscriber' },
      gift_sub: { enabled: true, color: '#ec4899', label: 'Gifted Subs' },
      donation: { enabled: true, color: '#f59e0b', label: 'Support' },
      raid: { enabled: true, color: '#38bdf8', label: 'Raid / Host' }
    }
  },
  viewersOverlay: {
    enabled: true,
    locked: true,
    bounds: { x: 40, y: 40, width: 360, height: 84 },
    layout: 'horizontal',
    showTotal: true,
    showZeroWhenOffline: true,
    fontSize: 15,
    iconSize: 18,
    bgColor: '#0e1018',
    bgOpacity: 0.78,
    cardRadius: 10,
    textColor: '#f3f4f6'
  },
  tts: {
    enabled: false,
    platforms: { twitch: true, kick: true, youtube: true, tiktok: true },
    commandEnabled: true,
    commandPrefix: '!tts',
    commandRoles: {
      everyone: false,
      follower: false,
      sub: true,
      vip: true,
      mod: true,
      broadcaster: true,
      founder: true,
      top_donator: true,
      regular: true,
      verified: false
    },
    autoEnabled: false,
    autoRoles: {
      everyone: false,
      follower: false,
      sub: true,
      vip: true,
      mod: false,
      broadcaster: false,
      founder: true,
      top_donator: true,
      regular: false,
      verified: false
    },
    voiceName: '',
    rate: 1.0,
    pitch: 1.0,
    volume: 0.85,
    readUsername: true,
    stripUsernameNumbers: false,
    usernameTemplate: '{user} says {message}',
    maxChars: 240,
    userCooldownSeconds: 10,
    globalCooldownSeconds: 0,
    maxQueueSize: 10,
    ignoreLinks: true,
    ignoreOtherCommands: true,
    ignoredUsers: '',
    blockedWords: ''
  },
  regulars: {
    entries: [],
    highlightEnabled: true,
    highlightColor: '#14b8a6',
    highlightOpacity: 0.24,
    vipHighlightEnabled: false,
    vipHighlightColor: '#ec4899',
    vipHighlightOpacity: 0.24
  }
};

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function deepMerge(target, source) {
  if (!isPlainObject(source)) return target;
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const srcVal = source[key];
    const tgtVal = target[key];
    if (isPlainObject(srcVal) && isPlainObject(tgtVal)) {
      result[key] = deepMerge(tgtVal, srcVal);
    } else if (srcVal !== undefined) {
      result[key] = (isPlainObject(srcVal) || Array.isArray(srcVal)) ? deepClone(srcVal) : srcVal;
    }
  }
  return result;
}

function mergeSettings(saved) {
  const base = deepClone(DEFAULT_SETTINGS);
  if (!isPlainObject(saved)) return base;
  return deepMerge(base, saved);
}

function parsePlatformUsernames(platformConfig) {
  const rawList = Array.isArray(platformConfig?.usernames) && platformConfig.usernames.length > 0
    ? platformConfig.usernames
    : String(platformConfig?.username || '').split(/[\n,]+/);

  const seen = new Set();
  const result = [];
  for (const item of rawList) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

const exported = {
  DEFAULT_ICONS,
  DEFAULT_SETTINGS,
  mergeSettings,
  deepMerge,
  deepClone,
  parsePlatformUsernames
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = exported;
} else {
  globalThis.OverlayDefaults = exported;
}
