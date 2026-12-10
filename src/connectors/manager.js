'use strict';

const { EventEmitter } = require('events');
const { TwitchConnector } = require('./twitch');
const { KickConnector } = require('./kick');
const { YouTubeConnector } = require('./youtube');
const { TikTokConnector } = require('./tiktok');
const { DonatorTracker } = require('../core/donatorTracker');

class ConnectorManager extends EventEmitter {
  constructor(options = {}) {
    super();
    this.donatorTracker = new DonatorTracker();
    this.connectors = {
      twitch: new TwitchConnector(),
      kick: new KickConnector({ fetchJson: options.fetchKickJson }),
      youtube: new YouTubeConnector(),
      tiktok: new TikTokConnector()
    };

    this.statuses = {
      twitch: { platform: 'twitch', state: 'idle', message: 'Disabled' },
      kick: { platform: 'kick', state: 'idle', message: 'Disabled' },
      youtube: { platform: 'youtube', state: 'idle', message: 'Disabled' },
      tiktok: { platform: 'tiktok', state: 'idle', message: 'Disabled' }
    };

    this.activeConfig = {
      twitch: '',
      kick: '',
      youtube: '',
      tiktok: ''
    };

    this.viewers = {
      twitch: { viewers: null, live: false },
      kick: { viewers: null, live: false },
      youtube: { viewers: null, live: false, streamCount: 0 },
      tiktok: { viewers: null, live: false }
    };

    this.sessionFollowers = new Set();
    this.logs = [];
    this._bindEvents();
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

  _bindEvents() {
    for (const [platform, conn] of Object.entries(this.connectors)) {
      conn.on('status', (status) => {
        this.statuses[platform] = status;
        this._appendLog(platform, status.state, status.message);
        this.emit('status', this.getState());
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
        this.viewers[platform] = {
          viewers: v?.viewers ?? null,
          live: Boolean(v?.live),
          ...(v?.streamCount !== undefined ? { streamCount: v.streamCount } : {})
        };
        this.emit('viewers', this.getViewers());
      });
    }
  }

  applyPlatformSettings(platformsSettings, forceReconnect = false) {
    if (platformsSettings?.youtube?.pollIntervalMs !== undefined) {
      this.connectors.youtube.setPollInterval(platformsSettings.youtube.pollIntervalMs);
    }

    for (const platform of Object.keys(this.connectors)) {
      const cfg = platformsSettings?.[platform] || { enabled: false, username: '' };
      const targetUser = cfg.enabled ? String(cfg.username || '').trim() : '';

      if (forceReconnect || targetUser !== this.activeConfig[platform]) {
        this.activeConfig[platform] = targetUser;
        if (targetUser) {
          this.connectors[platform].connect(targetUser);
        } else {
          this.connectors[platform].disconnect();
          this.viewers[platform] = {
            viewers: null,
            live: false,
            ...(platform === 'youtube' ? { streamCount: 0 } : {})
          };
          this.emit('viewers', this.getViewers());
        }
      }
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
    for (const conn of Object.values(this.connectors)) {
      conn.disconnect();
    }
  }
}

module.exports = { ConnectorManager };
