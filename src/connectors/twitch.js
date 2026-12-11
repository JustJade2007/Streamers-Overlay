'use strict';

const { EventEmitter } = require('events');
const WebSocket = require('ws');

const TWITCH_IRC_WS = 'wss://irc-ws.chat.twitch.tv:443';

function unescapeIrcTagValue(val) {
  if (!val) return '';
  return String(val)
    .replace(/\\s/g, ' ')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\:/g, ';')
    .replace(/\\\\/g, '\\');
}

function parseIrcLine(rawLine) {
  let line = String(rawLine || '').replace(/\r?\n$/, '');
  if (!line) return null;

  const tags = {};
  if (line.startsWith('@')) {
    const spaceIdx = line.indexOf(' ');
    if (spaceIdx === -1) return null;
    const tagPart = line.slice(1, spaceIdx);
    line = line.slice(spaceIdx + 1).trimStart();
    for (const pair of tagPart.split(';')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) {
        tags[pair] = '';
      } else {
        tags[pair.slice(0, eqIdx)] = unescapeIrcTagValue(pair.slice(eqIdx + 1));
      }
    }
  }

  let prefix = '';
  if (line.startsWith(':')) {
    const spaceIdx = line.indexOf(' ');
    if (spaceIdx === -1) return null;
    prefix = line.slice(1, spaceIdx);
    line = line.slice(spaceIdx + 1).trimStart();
  }

  let trailing = '';
  const trailingIdx = line.indexOf(' :');
  if (trailingIdx !== -1) {
    trailing = line.slice(trailingIdx + 2);
    line = line.slice(0, trailingIdx);
  } else if (line.startsWith(':')) {
    trailing = line.slice(1);
    line = '';
  }

  const parts = line.trim().split(/\s+/).filter(Boolean);
  const command = parts[0] || '';
  const params = parts.slice(1);

  return { tags, prefix, command, params, trailing };
}

function mapTwitchBadges(badgesTag) {
  const badges = [];
  if (!badgesTag) return badges;
  const items = String(badgesTag).split(',').filter(Boolean);
  const seen = new Set();

  for (const item of items) {
    const name = item.split('/')[0];
    let mapped = null;
    if (name === 'broadcaster') mapped = 'broadcaster';
    else if (name === 'moderator' || name === 'lead_moderator') mapped = 'mod';
    else if (name === 'vip') mapped = 'vip';
    else if (name === 'founder') mapped = 'founder';
    else if (name === 'subscriber') mapped = 'sub';
    else if (name === 'bits-leader' || name === 'sub-gifter') mapped = 'top_donator';
    else if (name === 'partner' || name === 'staff' || name === 'admin' || name === 'global_mod') mapped = 'verified';

    if (mapped && !seen.has(mapped)) {
      seen.add(mapped);
      badges.push(mapped);
    }
  }
  return badges;
}

function parseTwitchMessageParts(text, emotesTag) {
  const str = String(text || '');
  if (!str) return [];
  if (!emotesTag || typeof emotesTag !== 'string') {
    return [{ type: 'text', text: str }];
  }

  const chars = Array.from(str);
  const ranges = [];
  for (const group of emotesTag.split('/')) {
    const colonIdx = group.indexOf(':');
    if (colonIdx <= 0) continue;
    const emoteId = group.slice(0, colonIdx).trim();
    const positions = group.slice(colonIdx + 1).split(',');
    for (const pos of positions) {
      const [startStr, endStr] = pos.split('-');
      const start = Number.parseInt(startStr, 10);
      const end = Number.parseInt(endStr, 10);
      if (
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        end >= start &&
        end < chars.length
      ) {
        ranges.push({ start, end, emoteId });
      }
    }
  }

  if (ranges.length === 0) {
    return [{ type: 'text', text: str }];
  }

  ranges.sort((a, b) => a.start - b.start);
  const parts = [];
  let cursor = 0;

  for (const r of ranges) {
    if (r.start < cursor) continue;
    if (r.start > cursor) {
      parts.push({ type: 'text', text: chars.slice(cursor, r.start).join('') });
    }
    const emoteName = chars.slice(r.start, r.end + 1).join('');
    parts.push({
      type: 'emote',
      name: emoteName,
      url: `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(r.emoteId)}/default/dark/2.0`
    });
    cursor = r.end + 1;
  }

  if (cursor < chars.length) {
    parts.push({ type: 'text', text: chars.slice(cursor).join('') });
  }

  return parts;
}

function handleIrcMessage(parsed) {
  if (!parsed) return { chats: [], alerts: [] };
  const chats = [];
  const alerts = [];
  const tags = parsed.tags || {};

  if (parsed.command === 'PRIVMSG') {
    const prefixUser = parsed.prefix ? parsed.prefix.split('!')[0] : '';
    const username = prefixUser || tags['login'] || 'anonymous';
    const displayName = tags['display-name'] || username;
    let text = parsed.trailing || '';
    let isAction = false;

    if (text.startsWith('\x01ACTION ') && text.endsWith('\x01')) {
      isAction = true;
      text = text.slice(8, -1);
    }

    const badges = mapTwitchBadges(tags.badges);
    const bits = Number(tags.bits || 0);

    chats.push({
      id: tags.id || `tw-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      platform: 'twitch',
      username,
      displayName,
      color: tags.color || '',
      badges,
      message: text,
      messageParts: parseTwitchMessageParts(text, tags.emotes),
      isAction,
      timestamp: Number(tags['tmi-sent-ts']) || Date.now()
    });

    if (bits > 0) {
      alerts.push({
        id: `tw-bits-${tags.id || Date.now()}`,
        platform: 'twitch',
        type: 'donation',
        username,
        displayName,
        detail: `${bits} Bits`,
        message: text,
        value: bits,
        timestamp: Number(tags['tmi-sent-ts']) || Date.now()
      });
    }
  } else if (parsed.command === 'USERNOTICE') {
    const msgId = tags['msg-id'] || '';
    const username = tags.login || tags['display-name'] || 'someone';
    const displayName = tags['display-name'] || username;
    const ts = Number(tags['tmi-sent-ts']) || Date.now();
    const userMessage = parsed.trailing || '';

    if (msgId === 'sub' || msgId === 'resub') {
      const months = Number(tags['msg-param-cumulative-months'] || 1);
      const plan = tags['msg-param-sub-plan'] === 'Prime' ? 'Prime' : '';
      const detail = months > 1 ? `${months} months${plan ? ` (${plan})` : ''}` : (plan || 'New Sub');
      alerts.push({
        id: `tw-sub-${tags.id || ts}`,
        platform: 'twitch',
        type: 'sub',
        username,
        displayName,
        detail,
        message: userMessage,
        value: 500,
        timestamp: ts
      });
    } else if (msgId === 'subgift' || msgId === 'anonsubgift') {
      const recipient = tags['msg-param-recipient-display-name'] || tags['msg-param-recipient-user-name'] || 'a viewer';
      alerts.push({
        id: `tw-gift-${tags.id || ts}`,
        platform: 'twitch',
        type: 'gift_sub',
        username,
        displayName,
        detail: `Gifted a sub to ${recipient}`,
        message: userMessage,
        value: 500,
        timestamp: ts
      });
    } else if (msgId === 'submysterygift') {
      const count = Number(tags['msg-param-mass-gift-count'] || 1);
      alerts.push({
        id: `tw-mgift-${tags.id || ts}`,
        platform: 'twitch',
        type: 'gift_sub',
        username,
        displayName,
        detail: `Gifted ${count} subs to the community`,
        message: userMessage,
        value: count * 500,
        timestamp: ts
      });
    } else if (msgId === 'raid') {
      const viewers = Number(tags['msg-param-viewerCount'] || 0);
      const raider = tags['msg-param-displayName'] || displayName;
      alerts.push({
        id: `tw-raid-${tags.id || ts}`,
        platform: 'twitch',
        type: 'raid',
        username,
        displayName: raider,
        detail: viewers > 0 ? `Raiding with ${viewers} viewers` : 'Incoming Raid',
        message: '',
        value: 0,
        timestamp: ts
      });
    }
  }

  return { chats, alerts };
}

function parseTwitchGqlViewers(json) {
  const stream = json?.data?.user?.stream;
  if (!stream) return { live: false, viewers: 0 };
  return {
    live: true,
    viewers: Math.max(0, Number(stream.viewersCount) || 0)
  };
}

class TwitchConnector extends EventEmitter {
  constructor() {
    super();
    this.ws = null;
    this.channel = '';
    this.stopped = true;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.pingTimer = null;
    this.viewerTimer = null;
  }

  _emitStatus(state, message) {
    this.emit('status', { platform: 'twitch', state, message });
  }

  async _fetchViewers() {
    if (this.stopped || !this.channel) return;
    try {
      const res = await fetch('https://gql.twitch.tv/gql', {
        method: 'POST',
        headers: {
          'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          query: 'query($login:String!){user(login:$login){stream{viewersCount}}}',
          variables: { login: this.channel }
        })
      });
      if (!res.ok || this.stopped) return;
      const json = await res.json();
      if (this.stopped) return;
      const parsed = parseTwitchGqlViewers(json);
      this.emit('viewers', { platform: 'twitch', live: parsed.live, viewers: parsed.viewers });
    } catch (_) {}
  }

  _startViewerPolling() {
    clearInterval(this.viewerTimer);
    this._fetchViewers();
    this.viewerTimer = setInterval(() => this._fetchViewers(), 15000);
  }

  connect(username) {
    const clean = String(username || '').trim().replace(/^@/, '').toLowerCase();
    this.disconnect();

    if (!clean) {
      this._emitStatus('idle', 'Disabled');
      return;
    }

    this.channel = clean;
    this.stopped = false;
    this.reconnectAttempts = 0;
    this._openSocket();
    this._startViewerPolling();
  }

  _openSocket() {
    if (this.stopped) return;
    this._emitStatus('connecting', `Connecting to #${this.channel}...`);

    try {
      this.ws = new WebSocket(TWITCH_IRC_WS);
    } catch (err) {
      this._scheduleReconnect(`Connection error: ${err.message}`);
      return;
    }

    const ws = this.ws;

    ws.on('open', () => {
      if (this.stopped || ws !== this.ws) return;
      const anonId = Math.floor(10000 + Math.random() * 89999);
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');
      ws.send(`NICK justinfan${anonId}`);
      ws.send(`JOIN #${this.channel}`);

      this.reconnectAttempts = 0;
      this._emitStatus('connected', `Connected to #${this.channel}`);

      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send('PING :tmi.twitch.tv');
        }
      }, 240000);
    });

    ws.on('message', (data) => {
      if (this.stopped || ws !== this.ws) return;
      const lines = data.toString('utf8').split('\r\n');
      for (const rawLine of lines) {
        if (!rawLine) continue;
        if (rawLine.startsWith('PING')) {
          const payload = rawLine.slice(4);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(`PONG${payload}`);
          }
          continue;
        }
        const parsed = parseIrcLine(rawLine);
        if (!parsed) continue;
        if (parsed.command === 'NOTICE' && /msg_channel_suspended|does not exist/i.test(parsed.trailing)) {
          this._emitStatus('error', parsed.trailing);
          continue;
        }
        const { chats, alerts } = handleIrcMessage(parsed);
        for (const chat of chats) this.emit('chat', chat);
        for (const alert of alerts) this.emit('alert', alert);
      }
    });

    ws.on('close', () => {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (!this.stopped && ws === this.ws) {
        this._scheduleReconnect('Disconnected from Twitch IRC');
      }
    });

    ws.on('error', (err) => {
      if (!this.stopped && ws === this.ws) {
        this._emitStatus('reconnecting', `Socket error: ${err.message}`);
      }
    });
  }

  _scheduleReconnect(reason) {
    if (this.stopped) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectAttempts += 1;
    const delay = Math.min(30000, 2000 * Math.pow(1.5, Math.min(this.reconnectAttempts - 1, 6)));
    this._emitStatus('reconnecting', `${reason} — retrying in ${Math.round(delay / 1000)}s`);
    this.reconnectTimer = setTimeout(() => this._openSocket(), delay);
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
    this.emit('viewers', { platform: 'twitch', live: false, viewers: null });
    this._emitStatus('idle', 'Disconnected');
  }
}

module.exports = {
  TwitchConnector,
  parseIrcLine,
  mapTwitchBadges,
  parseTwitchMessageParts,
  handleIrcMessage,
  parseTwitchGqlViewers
};
