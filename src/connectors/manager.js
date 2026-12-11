'use strict';

const { EventEmitter } = require('events');
const { TwitchConnector } = require('./twitch');
const { KickConnector } = require('./kick');
const { YouTubeConnector } = require('./youtube');
const { TikTokConnector } = require('./tiktok');
const { DonatorTracker } = require('../core/donatorTracker');
const { parsePlatformUsernames } = require('../shared/defaults');

const PLATFORMS = ['twitch', 'kick', 'youtube', 'tiktok'];

class ConnectorManager extends EventEmitter {
  constructor(options = {}) {
    super();
    this.donatorTracker = new DonatorTracker();
    this.fetchKickJson = options.fetchKickJson;
    this.youtubePollIntervalMs = 1000;

    this.platformPools = {};
    this.channelStatuses = {};
    this.channelViewers = {};
    this.statuses = {};
    this.viewers = {};

    for (const platform of PLATFORMS) {
      this.platformPools[platform] = new Map();
      this.channelStatuses[platform] = new Map();
      this.channelViewers[platform] = new Map();
      this.statuses[platform] = { platform, state: 'idle', message: 'Disabled' };
      this.viewers[platform] = {
        viewers: null,
        live: false,
        ...(platform === 'youtube' ? { streamCount: 0 } : {})
      };
    }

    this.sessionFollowers = new Set();
    this.logs = [];
  }

  _appendLog(platform, state, message) {
    this.logs.unshift({
      timestamp: Date.now(),
      platform,
      state,
      message
    });
    if (this.logs.length > 100) {
      this.logs.length = 100;
    }
  }

  _createConnector(platform) {
    if (platform === 'twitch') return new TwitchConnector();
    if (platform === 'kick') return new KickConnector({ fetchJson: this.fetchKickJson });
    if (platform === 'youtube') {
      const yt = new YouTubeConnector();
      yt.setPollInterval(this.youtubePollIntervalMs);
      return yt;
    }
    if (platform === 'tiktok') return new TikTokConnector();
    throw new Error(`Unknown platform: ${platform}`);
  }

  _bindConnector(platform, channelKey, conn) {
    conn.on('status', (status) => {
      this.channelStatuses[platform].set(channelKey, status);
      this._appendLog(platform, status.state, status.message);
      this._recomputePlatformStatus(platform);
    });

    conn.on('chat', (chatMsg) => {
      const enriched = { ...chatMsg, badges: [...(chatMsg.badges || [])] };
      const followerKey = `${String(enriched.platform || '').toLowerCase()}:${String(enriched.username || '').trim().toLowerCase()}`;
      enriched.isFollower = Boolean(enriched.isFollower || this.sessionFollowers.has(followerKey));
      if (
        this.donatorTracker.isTopDonator(enriched.platform, enriched.username) &&
        !enriched.badges.includes('top_donator')
      ) {
        enriched.badges.push('top_donator');
      }
      this.emit('chat', enriched);
    });

    conn.on('alert', (alertEvt) => {
      if (alertEvt.type === 'follow' && alertEvt.username) {
        const followerKey = `${String(alertEvt.platform || '').toLowerCase()}:${String(alertEvt.username).trim().toLowerCase()}`;
        this.sessionFollowers.add(followerKey);
      }
      if (alertEvt.value > 0 && (alertEvt.type === 'donation' || alertEvt.type === 'gift_sub')) {
        this.donatorTracker.recordContribution(
          alertEvt.platform,
          alertEvt.username,
          alertEvt.displayName,
          alertEvt.value,
          alertEvt.detail
        );
        this.emit('leaderboard', this.donatorTracker.getLeaderboard());
      }
      this.emit('alert', alertEvt);
    });

    conn.on('viewers', (v) => {
      this.channelViewers[platform].set(channelKey, {
        viewers: v?.viewers ?? null,
        live: Boolean(v?.live),
        ...(v?.streamCount !== undefined ? { streamCount: v.streamCount } : {})
      });
      this._recomputePlatformViewers(platform);
    });
  }

  _recomputePlatformStatus(platform) {
    const poolSize = this.platformPools[platform].size;
    if (poolSize === 0) {
      this.statuses[platform] = { platform, state: 'idle', message: 'Disabled' };
      this.emit('status', this.getState());
      return;
    }

    const entries = Array.from(this.channelStatuses[platform].values());
    if (poolSize === 1 && entries.length === 1) {
      this.statuses[platform] = { ...entries[0], platform };
      this.emit('status', this.getState());
      return;
    }

    const connectedCount = entries.filter((s) => s.state === 'connected').length;
    const connectingCount = entries.filter((s) => s.state === 'connecting' || s.state === 'reconnecting').length;
    const errorCount = entries.filter((s) => s.state === 'error').length;
    const offlineCount = entries.filter((s) => s.state === 'offline').length;

    let state = 'idle';
    if (connectedCount > 0) state = 'connected';
    else if (connectingCount > 0) state = 'connecting';
    else if (errorCount > 0) state = 'error';
    else if (offlineCount > 0) state = 'offline';

    let message = `${connectedCount}/${poolSize} connected`;
    if (connectedCount === poolSize) {
      message = `Connected (${poolSize}/${poolSize})`;
    } else if (connectedCount === 0 && connectingCount > 0) {
      message = `Connecting (${poolSize} channels)...`;
    } else if (connectedCount === 0 && offlineCount === poolSize) {
      message = `Offline (${poolSize} channels)`;
    }

    this.statuses[platform] = { platform, state, message };
    this.emit('status', this.getState());
  }

  _recomputePlatformViewers(platform) {
    const entries = Array.from(this.channelViewers[platform].values());
    if (this.platformPools[platform].size === 0 || entries.length === 0) {
      this.viewers[platform] = {
        viewers: null,
        live: false,
        ...(platform === 'youtube' ? { streamCount: 0 } : {})
      };
      this.emit('viewers', this.getViewers());
      return;
    }

    let anyLive = false;
    let totalViewers = 0;
    let hasNumeric = false;
    let totalStreams = 0;

    for (const entry of entries) {
      if (entry.live) anyLive = true;
      if (typeof entry.viewers === 'number' && Number.isFinite(entry.viewers)) {
        totalViewers += entry.viewers;
        hasNumeric = true;
      }
      if (typeof entry.streamCount === 'number' && Number.isFinite(entry.streamCount)) {
        totalStreams += entry.streamCount;
      }
    }

    this.viewers[platform] = {
      viewers: hasNumeric ? totalViewers : null,
      live: anyLive,
      ...(platform === 'youtube' ? { streamCount: totalStreams } : {})
    };
    this.emit('viewers', this.getViewers());
  }

  applyPlatformSettings(platformsSettings, forceReconnect = false) {
    if (platformsSettings?.youtube?.pollIntervalMs !== undefined) {
      this.youtubePollIntervalMs = Math.max(500, Math.min(5000, Number(platformsSettings.youtube.pollIntervalMs) || 1000));
      for (const conn of this.platformPools.youtube.values()) {
        if (typeof conn.setPollInterval === 'function') {
          conn.setPollInterval(this.youtubePollIntervalMs);
        }
      }
    }

    for (const platform of PLATFORMS) {
      const cfg = platformsSettings?.[platform] || { enabled: false, username: '', usernames: [] };
      const targetUsers = cfg.enabled ? parsePlatformUsernames(cfg) : [];
      const targetMap = new Map(targetUsers.map((u) => [u.toLowerCase(), u]));
      const pool = this.platformPools[platform];

      for (const [key, conn] of Array.from(pool.entries())) {
        if (forceReconnect || !targetMap.has(key)) {
          conn.removeAllListeners();
          conn.disconnect();
          pool.delete(key);
          this.channelStatuses[platform].delete(key);
          this.channelViewers[platform].delete(key);
        }
      }

      for (const [key, rawUsername] of targetMap.entries()) {
        if (!pool.has(key)) {
          const conn = this._createConnector(platform);
          pool.set(key, conn);
          this.channelStatuses[platform].set(key, { platform, state: 'connecting', message: `Connecting to ${rawUsername}...` });
          this._bindConnector(platform, key, conn);
          conn.connect(rawUsername);
        }
      }

      this._recomputePlatformStatus(platform);
      this._recomputePlatformViewers(platform);
    }
  }

  getViewers() {
    let total = 0;
    for (const entry of Object.values(this.viewers)) {
      if (typeof entry.viewers === 'number' && Number.isFinite(entry.viewers) && entry.viewers > 0) {
        total += entry.viewers;
      }
    }
    return {
      platforms: {
        twitch: { ...this.viewers.twitch },
        kick: { ...this.viewers.kick },
        youtube: { ...this.viewers.youtube },
        tiktok: { ...this.viewers.tiktok }
      },
      total
    };
  }

  reconnectAll(platformsSettings) {
    this.applyPlatformSettings(platformsSettings, true);
  }

  getState() {
    return {
      statuses: { ...this.statuses },
      logs: [...this.logs]
    };
  }

  getLeaderboard() {
    return this.donatorTracker.getLeaderboard();
  }

  resetLeaderboard() {
    this.donatorTracker.reset();
    this.emit('leaderboard', []);
  }

  disconnectAll() {
    for (const platform of PLATFORMS) {
      for (const conn of this.platformPools[platform].values()) {
        conn.removeAllListeners();
        conn.disconnect();
      }
      this.platformPools[platform].clear();
      this.channelStatuses[platform].clear();
      this.channelViewers[platform].clear();
    }
  }
}

module.exports = { ConnectorManager };
