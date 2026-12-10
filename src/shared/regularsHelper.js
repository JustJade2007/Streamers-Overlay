(function (root) {
  'use strict';

  function normalizeUsername(name) {
    return String(name || '').trim().replace(/^@+/, '').toLowerCase();
  }

  function isRegularUser(msg, entries) {
    if (!msg || !Array.isArray(entries) || entries.length === 0) return false;
    const platform = String(msg.platform || '').trim().toLowerCase();
    const uname = normalizeUsername(msg.username);
    const dname = normalizeUsername(msg.displayName);
    if (!platform || (!uname && !dname)) return false;

    for (const entry of entries) {
      if (!entry || !entry.username) continue;
      const entryName = normalizeUsername(entry.username);
      if (!entryName) continue;
      const platforms = Array.isArray(entry.platforms)
        ? entry.platforms.map((p) => String(p).trim().toLowerCase())
        : [];
      if (!platforms.includes(platform)) continue;
      if (entryName === uname || entryName === dname) {
        return true;
      }
    }
    return false;
  }

  function resolveMessageHighlight(msg, regularsSettings) {
    const r = regularsSettings || {};
    const badges = Array.isArray(msg?.badges) ? msg.badges : [];
    const isRegular = badges.includes('regular') || isRegularUser(msg, r.entries);
    const isVip = badges.includes('vip');

    if (isRegular && r.highlightEnabled) {
      return {
        active: true,
        kind: 'regular',
        color: r.highlightColor || '#14b8a6',
        opacity: Number.isFinite(Number(r.highlightOpacity)) ? Number(r.highlightOpacity) : 0.24
      };
    }

    if (isVip && r.vipHighlightEnabled) {
      return {
        active: true,
        kind: 'vip',
        color: r.vipHighlightColor || '#ec4899',
        opacity: Number.isFinite(Number(r.vipHighlightOpacity)) ? Number(r.vipHighlightOpacity) : 0.24
      };
    }

    return { active: false, kind: null };
  }

  const exported = {
    normalizeUsername,
    isRegularUser,
    resolveMessageHighlight
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.RegularsHelper = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
