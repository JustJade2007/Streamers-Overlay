'use strict';

const { EventEmitter } = require('events');
const { TikTokLiveConnection, WebcastEvent, ControlEvent } = require('tiktok-live-connector');

function extractTikTokBadges(data, streamerUsername) {
  const badges = [];
  const seen = new Set();
  const user = data?.user || {};
  const identity = data?.userIdentity || {};
  const uname = String(user.uniqueId || user.displayId || '').toLowerCase();

  const add = (b) => {
    if (!seen.has(b)) {
      seen.add(b);
      badges.push(b);
    }
  };

  if (identity.isAnchor || (streamerUsername && uname === streamerUsername.toLowerCase())) {
    add('broadcaster');
  }
  if (identity.isModeratorOfAnchor || user.userAttr?.isAdmin || user.userAttr?.isChannelAdmin) {
    add('mod');
  }
  if (identity.isSubscriberOfAnchor || user.subscribeInfo?.isSubscribed) {
    add('sub');
  }
  if (user.verified) {
    add('verified');
  }
  if (Number(user.topVipNo || 0) > 0) {
    add('vip');
  }
  if (Number(data?.topGifterRank || 0) > 0 && Number(data?.topGifterRank) <= 3) {
    add('top_donator');
  }

  return badges;
}

function parseTikTokMessageParts(text, emotesArr) {
  const parts = [];
  const str = String(text || '');
  if (str) {
    parts.push({ type: 'text', text: str });
  }
  if (Array.isArray(emotesArr)) {
    for (const item of emotesArr) {
      const emoteObj = item?.emote || item;
      const rawUrl =
        emoteObj?.image?.imageUrl ||
        emoteObj?.image?.urlList?.[0] ||
        item?.imageUrl ||
        '';
      if (typeof rawUrl === 'string' && /^https:\/\//i.test(rawUrl)) {
        const name = String(emoteObj?.emoteId || emoteObj?.name || 'emote');
        if (parts.length > 0) {
          parts.push({ type: 'text', text: ' ' });
        }
        parts.push({ type: 'emote', name, url: rawUrl });
      }
    }
  }
  return parts;
}

function parseTikTokRoomViewers(data) {
  if (!data || typeof data !== 'object') return 0;
  const raw = data.viewerCount ?? data.total ?? data.user_count ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

class TikTokConnector extends EventEmitter {
  constructor() {
    super();
    this.client = null;
    this.username = '';
    this.stopped = true;
    this.retryTimer = null;
  }

  _emitStatus(state, message) {
    this.emit('status', { platform: 'tiktok', state, message });
  }

  connect(username) {
    const clean = String(username || '').trim().replace(/^@/, '');
    this.disconnect();

    if (!clean) {
      this._emitStatus('idle', 'Disabled');
      return;
    }

    this.username = clean;
    this.stopped = false;
    this._startConnection();
  }

  _startConnection() {
    if (this.stopped) return;
    this._emitStatus('connecting', `Connecting to @${this.username} on TikTok LIVE...`);

    const client = new TikTokLiveConnection(this.username, {
      processInitialData: false,
      enableExtendedGiftInfo: true
    });
    this.client = client;

    client.on(WebcastEvent.CHAT, (data) => {
      if (this.stopped || client !== this.client) return;
      const user = data?.user || {};
      const uname = user.uniqueId || user.displayId || user.nickname || 'tiktok_user';
      const displayName = user.nickname || uname;
      const isFollower = Boolean(
        data?.userIdentity?.isFollowerOfAnchor || Number(user?.followInfo?.followStatus || 0) > 0
      );

      const text = data?.content || data?.comment || '';
      this.emit('chat', {
        id: data?.common?.msgId || `tt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        platform: 'tiktok',
        username: uname,
        displayName,
        color: '',
        badges: extractTikTokBadges(data, this.username),
        isFollower,
        message: text,
        messageParts: parseTikTokMessageParts(text, data?.emotes),
        isAction: false,
        timestamp: Date.now()
      });
    });

    if (WebcastEvent.EMOTE) {
      client.on(WebcastEvent.EMOTE, (data) => {
        if (this.stopped || client !== this.client) return;
        const user = data?.user || {};
        const uname = user.uniqueId || user.displayId || user.nickname || 'tiktok_user';
        const displayName = user.nickname || uname;
        const emotes = Array.isArray(data?.emoteList) ? data.emoteList : (data?.emote ? [data.emote] : []);
        const parts = parseTikTokMessageParts('', emotes);
        if (parts.length === 0) return;
        this.emit('chat', {
          id: data?.common?.msgId || `tt-emote-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          platform: 'tiktok',
          username: uname,
          displayName,
          color: '',
          badges: extractTikTokBadges(data, this.username),
          isFollower: Boolean(data?.userIdentity?.isFollowerOfAnchor),
          message: parts.filter((p) => p.type === 'emote').map((p) => p.name).join(' '),
          messageParts: parts,
          isAction: false,
          timestamp: Date.now()
        });
      });
    }

    client.on(WebcastEvent.GIFT, (data) => {
      if (this.stopped || client !== this.client) return;
      const giftType = data?.gift?.type ?? data?.giftType;
      const repeatEnd = Boolean(data?.repeatEnd);
      // Avoid flooding alerts mid-streak; emit when non-streak or streak ends
      if (giftType === 1 && !repeatEnd) return;

      const user = data?.user || {};
      const uname = user.uniqueId || user.displayId || user.nickname || 'tiktok_gifter';
      const displayName = user.nickname || uname;
      const giftName = data?.gift?.name || data?.extendedGiftInfo?.name || 'Gift';
      const count = Number(data?.repeatCount || 1);
      const unitDiamonds = Number(data?.gift?.diamondCount || data?.extendedGiftInfo?.diamond_count || 1);
      const totalDiamonds = unitDiamonds * count;

      this.emit('alert', {
        id: `tt-gift-${data?.common?.msgId || Date.now()}`,
        platform: 'tiktok',
        type: 'donation',
        username: uname,
        displayName,
        detail: `${count}x ${giftName} (${totalDiamonds} diamonds)`,
        message: '',
        value: totalDiamonds,
        timestamp: Date.now()
      });
    });

    client.on(WebcastEvent.FOLLOW, (data) => {
      if (this.stopped || client !== this.client) return;
      const user = data?.user || {};
      const uname = user.uniqueId || user.displayId || user.nickname || 'new_follower';
      const displayName = user.nickname || uname;

      this.emit('alert', {
        id: `tt-follow-${data?.common?.msgId || Date.now()}`,
        platform: 'tiktok',
        type: 'follow',
        username: uname,
        displayName,
        detail: 'Followed on TikTok',
        message: '',
        value: 0,
        timestamp: Date.now()
      });
    });

    client.on(WebcastEvent.SUB_NOTIFY, (data) => {
      if (this.stopped || client !== this.client) return;
      const user = data?.user || {};
      const uname = user.uniqueId || user.displayId || user.nickname || 'subscriber';
      const displayName = user.nickname || uname;
      const months = Number(data?.subMonth || 1);

      this.emit('alert', {
        id: `tt-sub-${data?.common?.msgId || Date.now()}`,
        platform: 'tiktok',
        type: 'sub',
        username: uname,
        displayName,
        detail: months > 1 ? `Subscribed (${months} months)` : 'New TikTok Subscriber',
        message: '',
        value: 500,
        timestamp: Date.now()
      });
    });

    client.on(WebcastEvent.ROOM_USER, (data) => {
      if (this.stopped || client !== this.client) return;
      this.emit('viewers', {
        platform: 'tiktok',
        live: true,
        viewers: parseTikTokRoomViewers(data)
      });
    });

    client.on(WebcastEvent.STREAM_END, () => {
      if (this.stopped || client !== this.client) return;
      this.emit('viewers', { platform: 'tiktok', live: false, viewers: 0 });
      this._scheduleRetry('offline', 'TikTok LIVE ended — checking again in 30s');
    });

    client.on(ControlEvent.DISCONNECTED, () => {
      if (!this.stopped && client === this.client) {
        this.emit('viewers', { platform: 'tiktok', live: false, viewers: 0 });
        this._scheduleRetry('reconnecting', 'Disconnected from TikTok LIVE — retrying in 30s');
      }
    });

    client.on(ControlEvent.ERROR, (err) => {
      if (!this.stopped && client === this.client) {
        const msg = err?.message || String(err || 'Unknown error');
        this._emitStatus('reconnecting', `TikTok notice: ${msg}`);
      }
    });

    client.connect()
      .then((state) => {
        if (this.stopped || client !== this.client) return;
        const initialCount = parseTikTokRoomViewers(state?.roomInfo);
        this.emit('viewers', { platform: 'tiktok', live: true, viewers: initialCount });
        this._emitStatus('connected', `Connected to @${this.username} (Room ${state?.roomId || 'live'})`);
      })
      .catch((err) => {
        if (this.stopped || client !== this.client) return;
        const msg = err?.message || String(err || 'Offline');
        const isOffline = /offline|not found|not live|room_id/i.test(msg);
        this.emit('viewers', { platform: 'tiktok', live: false, viewers: 0 });
        this._scheduleRetry(
          isOffline ? 'offline' : 'reconnecting',
          isOffline ? `@${this.username} is offline — checking every 30s` : `TikTok connect failed (${msg}) — retrying in 30s`
        );
      });
  }

  _scheduleRetry(state, message) {
    if (this.stopped) return;
    clearTimeout(this.retryTimer);
    if (this.client) {
      try {
        this.client.removeAllListeners();
        this.client.disconnect();
      } catch (_) {}
      this.client = null;
    }
    this._emitStatus(state, message);
    this.retryTimer = setTimeout(() => this._startConnection(), 30000);
  }

  disconnect() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.client) {
      try {
        this.client.removeAllListeners();
        this.client.disconnect();
      } catch (_) {}
      this.client = null;
    }
    this.emit('viewers', { platform: 'tiktok', live: false, viewers: null });
    this._emitStatus('idle', 'Disconnected');
  }
}

module.exports = {
  TikTokConnector,
  extractTikTokBadges,
  parseTikTokMessageParts,
  parseTikTokRoomViewers
};
