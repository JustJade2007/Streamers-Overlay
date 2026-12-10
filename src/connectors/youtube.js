'use strict';

const { EventEmitter } = require('events');

const YT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+cb'
};

function runsToText(runsOrSimple) {
  if (!runsOrSimple) return '';
  if (typeof runsOrSimple.simpleText === 'string') return runsOrSimple.simpleText;
  if (!Array.isArray(runsOrSimple.runs)) return '';
  return runsOrSimple.runs
    .map((run) => {
      if (typeof run.text === 'string') return run.text;
      if (run.emoji?.shortcuts?.[0]) return run.emoji.shortcuts[0];
      if (run.emoji?.emojiId) return run.emoji.emojiId;
      return '';
    })
    .join('');
}

function mapYouTubeBadges(authorBadges) {
  const badges = [];
  if (!Array.isArray(authorBadges)) return badges;
  const seen = new Set();

  for (const entry of authorBadges) {
    const r = entry?.liveChatAuthorBadgeRenderer;
    if (!r) continue;
    const iconType = String(r.icon?.iconType || '').toUpperCase();
    const tooltip = String(r.tooltip || '').toLowerCase();
    let mapped = null;

    if (iconType === 'OWNER') mapped = 'broadcaster';
    else if (iconType === 'MODERATOR') mapped = 'mod';
    else if (iconType === 'VERIFIED') mapped = 'verified';
    else if (r.customThumbnail || tooltip.includes('member')) mapped = 'sub';

    if (mapped && !seen.has(mapped)) {
      seen.add(mapped);
      badges.push(mapped);
    }
  }
  return badges;
}

function parseNumericAmount(amountStr) {
  if (!amountStr) return 0;
  const match = String(amountStr).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : 0;
}

function parseYouTubeActions(actions) {
  const chats = [];
  const alerts = [];
  if (!Array.isArray(actions)) return { chats, alerts };

  for (const action of actions) {
    const item = action?.addChatItemAction?.item;
    if (!item) continue;

    if (item.liveChatTextMessageRenderer) {
      const r = item.liveChatTextMessageRenderer;
      const displayName = runsToText(r.authorName) || 'YouTube User';
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();
      chats.push({
        id: r.id || `yt-${ts}-${Math.random().toString(36).slice(2, 8)}`,
        platform: 'youtube',
        username: displayName,
        displayName,
        color: '',
        badges: mapYouTubeBadges(r.authorBadges),
        message: runsToText(r.message),
        isAction: false,
        timestamp: ts
      });
    } else if (item.liveChatPaidMessageRenderer) {
      const r = item.liveChatPaidMessageRenderer;
      const displayName = runsToText(r.authorName) || 'YouTube Supporter';
      const amountText = runsToText(r.purchaseAmountText) || 'Super Chat';
      const text = runsToText(r.message);
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();
      const value = Math.max(100, Math.round(parseNumericAmount(amountText) * 100));

      chats.push({
        id: r.id || `yt-sc-${ts}`,
        platform: 'youtube',
        username: displayName,
        displayName,
        color: '#f59e0b',
        badges: [...new Set([...mapYouTubeBadges(r.authorBadges), 'top_donator'])],
        message: `[Super Chat ${amountText}] ${text}`.trim(),
        isAction: false,
        timestamp: ts
      });

      alerts.push({
        id: `yt-sc-alert-${r.id || ts}`,
        platform: 'youtube',
        type: 'donation',
        username: displayName,
        displayName,
        detail: `Super Chat (${amountText})`,
        message: text,
        value,
        timestamp: ts
      });
    } else if (item.liveChatPaidStickerRenderer) {
      const r = item.liveChatPaidStickerRenderer;
      const displayName = runsToText(r.authorName) || 'YouTube Supporter';
      const amountText = runsToText(r.purchaseAmountText) || 'Super Sticker';
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();
      const value = Math.max(100, Math.round(parseNumericAmount(amountText) * 100));

      alerts.push({
        id: `yt-ss-${r.id || ts}`,
        platform: 'youtube',
        type: 'donation',
        username: displayName,
        displayName,
        detail: `Super Sticker (${amountText})`,
        message: '',
        value,
        timestamp: ts
      });
    } else if (item.liveChatMembershipItemRenderer) {
      const r = item.liveChatMembershipItemRenderer;
      const displayName = runsToText(r.authorName) || 'New Member';
      const detail = runsToText(r.headerSubtext) || 'Joined Membership';
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();

      alerts.push({
        id: `yt-mem-${r.id || ts}`,
        platform: 'youtube',
        type: 'sub',
        username: displayName,
        displayName,
        detail,
        message: runsToText(r.message),
        value: 500,
        timestamp: ts
      });
    } else if (item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer) {
      const r = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
      const header = r.header?.liveChatSponsorshipsHeaderRenderer;
      const displayName = runsToText(header?.authorName) || 'YouTube Member';
      const detail = runsToText(header?.primaryText) || 'Gifted Memberships';
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();
      const countMatch = detail.match(/(\d+)/);
      const count = countMatch ? Number(countMatch[1]) : 1;

      alerts.push({
        id: `yt-gmem-${r.id || ts}`,
        platform: 'youtube',
        type: 'gift_sub',
        username: displayName,
        displayName,
        detail,
        message: '',
        value: count * 500,
        timestamp: ts
      });
    }
  }

  return { chats, alerts };
}

function buildYouTubeLiveUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('@')) return `https://www.youtube.com/${raw}/live`;
  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(raw)) return `https://www.youtube.com/channel/${raw}/live`;
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return `https://www.youtube.com/watch?v=${raw}`;
  return `https://www.youtube.com/@${raw}/live`;
}

class YouTubeConnector extends EventEmitter {
  constructor() {
    super();
    this.target = '';
    this.stopped = true;
    this.pollTimer = null;
    this.retryTimer = null;
    this.apiKey = '';
    this.clientVersion = '2.20250101.00.00';
    this.continuation = '';
    this.isFirstPoll = true;
    this.seenIds = new Set();
  }

  _emitStatus(state, message) {
    this.emit('status', { platform: 'youtube', state, message });
  }

  async connect(usernameOrHandle) {
    const clean = String(usernameOrHandle || '').trim();
    this.disconnect();

    if (!clean) {
      this._emitStatus('idle', 'Disabled');
      return;
    }

    this.target = clean;
    this.stopped = false;
    this.seenIds.clear();
    await this._discoverStream();
  }

  async _discoverStream() {
    if (this.stopped) return;
    this._emitStatus('connecting', `Checking YouTube live status for "${this.target}"...`);

    const url = buildYouTubeLiveUrl(this.target);
    let html = '';
    try {
      const res = await fetch(url, { headers: YT_HEADERS, redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      html = await res.text();
    } catch (err) {
      this._scheduleRetry('reconnecting', `YouTube lookup failed (${err.message})`);
      return;
    }

    if (this.stopped) return;

    const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
    const versionMatch = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
    const continuationMatch =
      html.match(/"liveChatRenderer":\{.*?"continuation":"([^"]+)"/) ||
      html.match(/"reloadContinuationData":\{"continuation":"([^"]+)"/);

    if (!apiKeyMatch || !continuationMatch) {
      this._scheduleRetry('offline', 'Stream offline or chat unavailable — checking every 30s');
      return;
    }

    this.apiKey = apiKeyMatch[1];
    if (versionMatch) this.clientVersion = versionMatch[1];
    this.continuation = continuationMatch[1];
    this.isFirstPoll = true;

    this._emitStatus('connected', `Connected to YouTube (${this.target})`);
    this._scheduleNextPoll(200);
  }

  _scheduleNextPoll(delayMs) {
    if (this.stopped) return;
    clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => this._pollOnce(), delayMs);
  }

  async _pollOnce() {
    if (this.stopped || !this.continuation || !this.apiKey) return;

    try {
      const res = await fetch(
        `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(this.apiKey)}`,
        {
          method: 'POST',
          headers: {
            ...YT_HEADERS,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: this.clientVersion
              }
            },
            continuation: this.continuation
          })
        }
      );

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const json = await res.json();
      if (this.stopped) return;

      const contBlock = json?.continuationContents?.liveChatContinuation;
      if (!contBlock) {
        this._scheduleRetry('offline', 'YouTube live chat ended — checking every 30s');
        return;
      }

      const actions = contBlock.actions || [];
      if (this.isFirstPoll) {
        this.isFirstPoll = false;
        const { chats, alerts } = parseYouTubeActions(actions);
        for (const c of chats) this._markSeen(c.id);
        for (const a of alerts) this._markSeen(a.id);
      } else {
        const { chats, alerts } = parseYouTubeActions(actions);
        for (const chat of chats) {
          if (this._markSeen(chat.id)) this.emit('chat', chat);
        }
        for (const alert of alerts) {
          if (this._markSeen(alert.id)) this.emit('alert', alert);
        }
      }

      const contItem = contBlock.continuations?.[0];
      const nextData = contItem?.invalidationContinuationData || contItem?.timedContinuationData;
      if (!nextData?.continuation) {
        this._scheduleRetry('offline', 'YouTube live chat closed — checking every 30s');
        return;
      }

      this.continuation = nextData.continuation;
      const waitMs = Math.min(10000, Math.max(1500, Number(nextData.timeoutMs) || 3000));
      this._scheduleNextPoll(waitMs);
    } catch (err) {
      this._scheduleRetry('reconnecting', `YouTube poll error (${err.message})`);
    }
  }

  _markSeen(id) {
    if (this.seenIds.has(id)) return false;
    this.seenIds.add(id);
    if (this.seenIds.size > 1500) {
      const oldest = this.seenIds.values().next().value;
      this.seenIds.delete(oldest);
    }
    return true;
  }

  _scheduleRetry(state, message) {
    if (this.stopped) return;
    clearTimeout(this.pollTimer);
    clearTimeout(this.retryTimer);
    this._emitStatus(state, message);
    this.retryTimer = setTimeout(() => this._discoverStream(), 30000);
  }

  disconnect() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    clearTimeout(this.retryTimer);
    this.pollTimer = null;
    this.retryTimer = null;
    this.continuation = '';
    this.apiKey = '';
    this._emitStatus('idle', 'Disconnected');
  }
}

module.exports = {
  YouTubeConnector,
  parseYouTubeActions,
  buildYouTubeLiveUrl
};
