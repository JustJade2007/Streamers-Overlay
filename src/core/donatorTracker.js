'use strict';

/**
 * Tracks session contributions per platform:username across Twitch bits/gifted subs,
 * Kick gifted subs, YouTube Super Chats/Stickers/Gift Memberships, and TikTok gift diamonds.
 */
class DonatorTracker {
  constructor() {
    this.entries = new Map();
  }

  _key(platform, username) {
    return `${String(platform || '').toLowerCase()}:${String(username || '').trim().toLowerCase()}`;
  }

  recordContribution(platform, username, displayName, value, label = '') {
    const numeric = Number(value);
    if (!username || !Number.isFinite(numeric) || numeric <= 0) return;

    const key = this._key(platform, username);
    const existing = this.entries.get(key);
    if (existing) {
      existing.total += numeric;
      existing.count += 1;
      existing.displayName = displayName || existing.displayName;
      existing.lastLabel = label || existing.lastLabel;
      existing.updatedAt = Date.now();
    } else {
      this.entries.set(key, {
        key,
        platform: String(platform).toLowerCase(),
        username: String(username).trim(),
        displayName: displayName || String(username).trim(),
        total: numeric,
        count: 1,
        lastLabel: label || '',
        updatedAt: Date.now()
      });
    }
  }

  getLeaderboard(limit = 10) {
    return Array.from(this.entries.values())
      .sort((a, b) => b.total - a.total || b.count - a.count || b.updatedAt - a.updatedAt)
      .slice(0, Math.max(1, limit));
  }

  isTopDonator(platform, username, topN = 3) {
    if (!username || this.entries.size === 0) return false;
    const key = this._key(platform, username);
    const top = this.getLeaderboard(topN);
    return top.some((entry) => entry.key === key && entry.total > 0);
  }

  reset() {
    this.entries.clear();
  }
}

module.exports = { DonatorTracker };
