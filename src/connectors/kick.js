'use strict';

const { EventEmitter } = require('events');
const WebSocket = require('ws');

const KICK_PUSHER_WS =
  'wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0-rc2&flash=false';

function cleanKickMessage(text) {
  if (!text) return '';
  return String(text).replace(/\[emote:\d+:([^\]]+)\]/g, ':$1:');
}

function parseKickMessageParts(rawText) {
  const str = String(rawText || '');
  if (!str) return [];

  const regex = /\[emote:(\d+):([^\]]+)\]/g;
  const parts = [];
  let lastIdx = 0;
  let match;

  while ((match = regex.exec(str)) !== null) {
    if (match.index > lastIdx) {
      parts.push({ type: 'text', text: str.slice(lastIdx, match.index) });
    }
    const id = match[1];
    const name = match[2];
    parts.push({
      type: 'emote',
      name: `:${name}:`,
      url: `https://files.kick.com/emotes/${encodeURIComponent(id)}/fullsize`
    });
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < str.length) {
    parts.push({ type: 'text', text: str.slice(lastIdx) });
  }

  return parts.length > 0 ? parts : [{ type: 'text', text: str }];
}

function mapKickBadges(badgesArr) {
  const badges = [];
  if (!Array.isArray(badgesArr)) return badges;
  const seen = new Set();

  for (const badge of badgesArr) {
    const type = String(badge?.type || badge?.text || '').toLowerCase();
    let mapped = null;
    if (type.includes('broadcaster')) mapped = 'broadcaster';
    else if (type.includes('moderator')) mapped = 'mod';
    else if (type.includes('vip')) mapped = 'vip';
    else if (type.includes('founder')) mapped = 'founder';
    else if (type.includes('subscriber')) mapped = 'sub';
    else if (type.includes('sub_gifter')) mapped = 'top_donator';
    else if (type.includes('verified') || type.includes('staff')) mapped = 'verified';

    if (mapped && !seen.has(mapped)) {
      seen.add(mapped);
      badges.push(mapped);
    }
  }
  return badges;
}

function parseKickPusherFrame(rawJson) {
  let frame;
  try {
    frame = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
  } catch (_) {
    return { chats: [], alerts: [], event: null };
  }
  if (!frame || !frame.event) return { chats: [], alerts: [], event: null };

  let data = frame.data;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch (_) {
      data = {};
    }
  }
  data = data || {};

  const chats = [];
  const alerts = [];
  const evt = frame.event;
  const now = Date.now();

  if (evt === 'App\\Events\\ChatMessageEvent' || evt === 'App\\Events\\ChatMessageSentEvent') {
    const sender = data.sender || {};
    const username = sender.slug || sender.username || 'kick_user';
    const displayName = sender.username || username;
    const identity = sender.identity || {};

    const rawContent = data.content ?? data.message ?? '';
    chats.push({
      id: data.id || `kick-${now}-${Math.random().toString(36).slice(2, 8)}`,
      platform: 'kick',
      username,
      displayName,
      color: identity.color || '',
      badges: mapKickBadges(identity.badges),
      message: cleanKickMessage(rawContent),
      messageParts: parseKickMessageParts(rawContent),
      isAction: false,
      timestamp: data.created_at ? Date.parse(data.created_at) || now : now
    });
  } else if (evt === 'App\\Events\\SubscriptionEvent') {
    const username = data.username || data.subscriber?.username || 'someone';
    const months = Number(data.months || 1);
    alerts.push({
      id: `kick-sub-${now}-${Math.random().toString(36).slice(2, 6)}`,
      platform: 'kick',
      type: 'sub',
      username,
      displayName: username,
      detail: months > 1 ? `${months} month subscription` : 'New Subscription',
      message: '',
      value: 500,
      timestamp: now
    });
  } else if (evt === 'App\\Events\\GiftedSubscriptionsEvent') {
    const gifter = data.gifter_username || data.gifter?.username || 'Anonymous';
    const giftedList = Array.isArray(data.gifted_usernames) ? data.gifted_usernames : [];
    const count = giftedList.length || Number(data.quantity || 1);
    alerts.push({
      id: `kick-gift-${now}-${Math.random().toString(36).slice(2, 6)}`,
      platform: 'kick',
      type: 'gift_sub',
      username: gifter,
      displayName: gifter,
      detail: `Gifted ${count} sub${count === 1 ? '' : 's'}`,
      message: giftedList.length === 1 ? `To ${giftedList[0]}` : '',
      value: count * 500,
      timestamp: now
    });
  } else if (evt === 'App\\Events\\FollowersUpdated' || evt === 'App\\Events\\FollowEvent') {
    const followerName = data.username || data.follower?.username || data.user?.username || '';
    if (followerName) {
      alerts.push({
        id: `kick-follow-${now}-${Math.random().toString(36).slice(2, 6)}`,
        platform: 'kick',
        type: 'follow',
        username: followerName,
        displayName: followerName,
        detail: 'Followed on Kick',
        message: '',
        value: 0,
        timestamp: now
      });
    }
  } else if (evt === 'App\\Events\\StreamHostEvent') {
    const hoster = data.host_username || data.username || 'Someone';
    const viewers = Number(data.number_viewers || data.viewers || 0);
    alerts.push({
      id: `kick-host-${now}-${Math.random().toString(36).slice(2, 6)}`,
      platform: 'kick',
      type: 'raid',
      username: hoster,
      displayName: hoster,
      detail: viewers > 0 ? `Hosting with ${viewers} viewers` : 'Channel Host',
      message: '',
      value: 0,
      timestamp: now
    });
  }

  return { chats, alerts, event: evt };
}

function parseKickChannelViewers(channelInfo) {
  const ls = channelInfo?.livestream;
  if (!ls) return { live: false, viewers: 0 };
  const live = Boolean(ls.is_live !== false);
  return {
    live,
    viewers: live ? Math.max(0, Number(ls.viewer_count) || 0) : 0
  };
}

class KickConnector extends EventEmitter {
  constructor(options = {}) {
    super();
    this.fetchJson = options.fetchJson || (async (url) => {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
        }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    this.ws = null;
    this.slug = '';
    this.stopped = true;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.pingTimer = null;
    this.viewerTimer = null;
  }

  _emitStatus(state, message) {
    this.emit('status', { platform: 'kick', state, message });
  }

  async _refreshViewers() {
    if (this.stopped || !this.slug) return;
    try {
      const channelInfo = await this.fetchJson(
        `https://kick.com/api/v2/channels/${encodeURIComponent(this.slug)}`
      );
      if (this.stopped) return;
      const parsed = parseKickChannelViewers(channelInfo);
      this.emit('viewers', { platform: 'kick', live: parsed.live, viewers: parsed.viewers });
    } catch (_) {}
  }

  _startViewerPolling() {
    clearInterval(this.viewerTimer);
    this.viewerTimer = setInterval(() => this._refreshViewers(), 20000);
  }

  async connect(username) {
    const clean = String(username || '').trim().replace(/^@/, '').toLowerCase();
    this.disconnect();

    if (!clean) {
      this._emitStatus('idle', 'Disabled');
      return;
    }

    this.slug = clean;
    this.stopped = false;
    this.reconnectAttempts = 0;
    await this._resolveAndConnect();
  }

  async _resolveAndConnect() {
    if (this.stopped) return;
    this._emitStatus('connecting', `Looking up Kick channel "${this.slug}"...`);

    let channelInfo;
    try {
      channelInfo = await this.fetchJson(`https://kick.com/api/v2/channels/${encodeURIComponent(this.slug)}`);
    } catch (err) {
      this._scheduleReconnect(`Could not reach Kick channel (${err.message})`);
      return;
    }

    if (this.stopped) return;

    const chatroomId = channelInfo?.chatroom?.id;
    const channelId = channelInfo?.id;
    if (!chatroomId) {
      this._scheduleReconnect(`Kick channel "${this.slug}" chatroom not found`);
      return;
    }

    const parsedViewers = parseKickChannelViewers(channelInfo);
    this.emit('viewers', { platform: 'kick', live: parsedViewers.live, viewers: parsedViewers.viewers });

    this._openSocket(chatroomId, channelId);
    this._startViewerPolling();
  }

  _openSocket(chatroomId, channelId) {
    if (this.stopped) return;
    this._emitStatus('connecting', `Connecting to Kick chatroom ${chatroomId}...`);

    let ws;
    try {
      ws = new WebSocket(KICK_PUSHER_WS);
      this.ws = ws;
    } catch (err) {
      this._scheduleReconnect(`WebSocket init failed: ${err.message}`);
      return;
    }

    ws.on('open', () => {
      if (this.stopped || ws !== this.ws) return;
      ws.send(JSON.stringify({
        event: 'pusher:subscribe',
        data: { auth: '', channel: `chatrooms.${chatroomId}.v2` }
      }));
      if (channelId) {
        ws.send(JSON.stringify({
          event: 'pusher:subscribe',
          data: { auth: '', channel: `channel.${channelId}` }
        }));
      }

      this.reconnectAttempts = 0;
      this._emitStatus('connected', `Connected to ${this.slug}`);

      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ event: 'pusher:ping', data: {} }));
        }
      }, 30000);
    });

    ws.on('message', (raw) => {
      if (this.stopped || ws !== this.ws) return;
      const { chats, alerts } = parseKickPusherFrame(raw.toString('utf8'));
      for (const chat of chats) this.emit('chat', chat);
      for (const alert of alerts) this.emit('alert', alert);
    });

    ws.on('close', () => {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (!this.stopped && ws === this.ws) {
        this._scheduleReconnect('Disconnected from Kick');
      }
    });

    ws.on('error', (err) => {
      if (!this.stopped && ws === this.ws) {
        this._emitStatus('reconnecting', `Kick socket error: ${err.message}`);
      }
    });
  }

  _scheduleReconnect(reason) {
    if (this.stopped) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectAttempts += 1;
    const delay = Math.min(30000, 3000 * Math.pow(1.5, Math.min(this.reconnectAttempts - 1, 5)));
    this._emitStatus('reconnecting', `${reason} — retrying in ${Math.round(delay / 1000)}s`);
    this.reconnectTimer = setTimeout(() => this._resolveAndConnect(), delay);
  }

  disconnect() {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    clearInterval(this.pingTimer);
    clearInterval(this.viewerTimer);
    this.reconnectTimer = null;
    this.pingTimer = null;
    this.viewerTimer = null;
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close();
      } catch (_) {}
      this.ws = null;
    }
    this.emit('viewers', { platform: 'kick', live: false, viewers: null });
    this._emitStatus('idle', 'Disconnected');
  }
}

module.exports = {
  KickConnector,
  cleanKickMessage,
  parseKickMessageParts,
  mapKickBadges,
  parseKickPusherFrame,
  parseKickChannelViewers
};
