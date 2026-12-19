'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const DEFAULT_PORT = 8765;
const MAX_SEEN_IDS = 500;

function isValidPort(value) {
  const num = Number(value);
  return Number.isInteger(num) && num >= 1 && num <= 65535;
}

/**
 * Reads Twitch Silly Rewards' OverlayPort from the platform's config directory
 * (%LOCALAPPDATA%\TwitchSillyRewards\config.json on Windows, or XDG config/data dirs on Linux/macOS).
 * Falls back to 8765 when missing or invalid.
 */
function readSillyRewardsPort(localAppDataDir, platform = process.platform) {
  try {
    const candidates = [];
    if (localAppDataDir) {
      candidates.push(path.join(localAppDataDir, 'TwitchSillyRewards', 'config.json'));
    } else if (platform === 'win32') {
      const baseDir = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      candidates.push(path.join(baseDir, 'TwitchSillyRewards', 'config.json'));
    } else {
      const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
      const xdgData = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
      candidates.push(path.join(xdgConfig, 'TwitchSillyRewards', 'config.json'));
      candidates.push(path.join(xdgData, 'TwitchSillyRewards', 'config.json'));
    }

    for (const configPath of candidates) {
      if (!fs.existsSync(configPath)) continue;
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && isValidPort(parsed.OverlayPort)) {
        return Number(parsed.OverlayPort);
      }
    }
  } catch (_) {}
  return DEFAULT_PORT;
}

function resolveTargetPort(configuredPort, localAppDataDir) {
  if (isValidPort(configuredPort)) {
    return Number(configuredPort);
  }
  return readSillyRewardsPort(localAppDataDir);
}

function parseTimestampMs(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string' && value.trim()) {
    const asNum = Number(value);
    if (Number.isFinite(asNum) && asNum > 0) return asNum;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return Date.now();
}

function normalizeRedemptionRecord(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rewardTitle = String(
    src.rewardTitle || src.RewardTitle || src.title || src.name || 'Channel Point Reward'
  ).trim() || 'Channel Point Reward';
  const viewerName = String(
    src.viewerName || src.ViewerName || src.userName || src.user_name || src.viewer || 'Viewer'
  ).trim() || 'Viewer';
  const viewerLogin = String(
    src.viewerLogin || src.userLogin || src.user_login || ''
  ).trim();
  const userInput = String(
    src.userInput ?? src.rawUserInput ?? src.RawUserInput ?? src.comment ?? src.message ?? ''
  ).trim();
  const cost = Math.max(0, Number(src.cost ?? src.rewardCost ?? src.Cost ?? 0) || 0);
  const timestamp = parseTimestampMs(src.redeemedAt || src.RedeemedAt || src.timestamp);
  const id = String(
    src.id || src.redemptionId || src.RedemptionId || `${rewardTitle}:${viewerLogin || viewerName}:${timestamp}`
  );

  return {
    id,
    rewardId: String(src.rewardId || src.RewardId || ''),
    rewardTitle,
    cost,
    viewerName,
    viewerLogin,
    userInput,
    timestamp
  };
}

function formatRedemptionAlert(redemption, cfg = {}) {
  const rec = redemption && typeof redemption === 'object' ? redemption : {};
  const showTitle = cfg.showRewardTitle !== false;
  const showCost = cfg.showCost !== false;
  const showInput = cfg.showUserInput !== false;

  const rewardTitle = String(rec.rewardTitle || 'Channel Point Reward').trim() || 'Channel Point Reward';
  const cost = Math.max(0, Number(rec.cost) || 0);

  let detail = '';
  if (showTitle && showCost && cost > 0) {
    detail = `${rewardTitle} (${cost.toLocaleString()} pts)`;
  } else if (showTitle) {
    detail = rewardTitle;
  } else if (showCost && cost > 0) {
    detail = `${cost.toLocaleString()} pts`;
  }

  return {
    id: `cp-${rec.id || Date.now()}`,
    platform: 'twitch',
    type: 'channel_points',
    username: rec.viewerLogin || rec.viewerName || 'viewer',
    displayName: rec.viewerName || rec.viewerLogin || 'Viewer',
    detail,
    message: showInput ? String(rec.userInput || '').trim() : '',
    rewardTitle,
    cost,
    value: 0,
    source: 'twitchsillyrewards',
    timestamp: rec.timestamp || Date.now()
  };
}

function clampPollIntervalMs(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 1000;
  return Math.max(500, Math.min(5000, Math.round(num)));
}

function buildOverlayFingerprint(item) {
  const name = String(item?.name || '').trim();
  const viewer = String(item?.viewer || '').trim();
  const comment = String(item?.comment || '').trim();
  const duration = Number(item?.duration) || 0;
  return `${name}|${viewer}|${comment}|${duration}`;
}

/**
 * Polls the local Twitch Silly Rewards HTTP server (http://localhost:<port>)
 * to detect launch state and emit Channel Point redemption alerts.
 */
class SillyRewardsConnector extends EventEmitter {
  constructor(options = {}) {
    super();
    this.fetchFn = options.fetchFn || globalThis.fetch;
    this.localAppDataDir = options.localAppDataDir;
    this.timeoutMs = Math.max(300, Number(options.timeoutMs) || 2000);

    this.config = {
      enabled: true,
      port: 0,
      pollIntervalMs: 1000,
      showRewardTitle: true,
      showCost: true,
      showUserInput: true
    };

    this.running = false;
    this.inFlight = false;
    this.initialized = false;
    this.seenIds = new Set();
    this.activeFingerprints = new Set();
    this.pollTimer = null;
    this.lastStatusSignature = '';
    this.status = {
      running: false,
      mode: 'disconnected',
      port: resolveTargetPort(0, this.localAppDataDir),
      url: `http://localhost:${resolveTargetPort(0, this.localAppDataDir)}`,
      message: 'Not Launched — Twitch Silly Rewards not detected'
    };
  }

  _rememberSeenId(id) {
    if (this.seenIds.has(id)) return;
    this.seenIds.add(id);
    while (this.seenIds.size > MAX_SEEN_IDS) {
      const oldest = this.seenIds.values().next().value;
      this.seenIds.delete(oldest);
    }
  }

  _emitStatusIfChanged(nextStatus) {
    const signature = JSON.stringify({
      running: nextStatus.running,
      mode: nextStatus.mode,
      port: nextStatus.port,
      broadcasterLogin: nextStatus.broadcasterLogin || '',
      eventSubConnected: nextStatus.eventSubConnected ?? null,
      appVersion: nextStatus.appVersion || '',
      activeCount: nextStatus.activeCount ?? null,
      queueCount: nextStatus.queueCount ?? null,
      message: nextStatus.message
    });
    this.status = nextStatus;
    if (signature !== this.lastStatusSignature) {
      this.lastStatusSignature = signature;
      this.emit('status', { ...nextStatus });
    }
  }

  _effectivePollIntervalMs() {
    if (this.config.enabled === false) return 3000;
    return clampPollIntervalMs(this.config.pollIntervalMs);
  }

  _restartTimer() {
    clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (!this.running) return;
    this.pollTimer = setInterval(() => {
      void this.pollNow();
    }, this._effectivePollIntervalMs());
  }

  applySettings(cpSettings = {}) {
    const prevInterval = this._effectivePollIntervalMs();
    const prevPort = this.config.port;
    this.config = {
      ...this.config,
      ...(cpSettings && typeof cpSettings === 'object' ? cpSettings : {})
    };
    const nextInterval = this._effectivePollIntervalMs();
    if (this.running && (nextInterval !== prevInterval || this.config.port !== prevPort)) {
      this._restartTimer();
      if (this.config.port !== prevPort) {
        this.initialized = false;
        this.seenIds.clear();
        this.activeFingerprints.clear();
        void this.pollNow();
      }
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._restartTimer();
    void this.pollNow();
  }

  stop() {
    this.running = false;
    clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  getStatus() {
    return { ...this.status };
  }

  async _fetchJsonWithTimeout(url) {
    if (typeof this.fetchFn !== 'function') {
      throw new Error('Fetch is unavailable');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal
      });
      if (!res || !res.ok) {
        return { ok: false, status: res ? res.status : 0, data: null };
      }
      const data = await res.json();
      return { ok: true, status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  async pollNow() {
    if (this.inFlight) return this.getStatus();
    this.inFlight = true;

    const port = resolveTargetPort(this.config.port, this.localAppDataDir);
    const baseUrl = `http://localhost:${port}`;

    try {
      // Step 1: Try full all-redemptions endpoint
      let redemptionsRes = null;
      try {
        redemptionsRes = await this._fetchJsonWithTimeout(`${baseUrl}/api/redemptions`);
      } catch (err) {
        // Network / timeout error means the companion app is not running on this port
        redemptionsRes = null;
      }

      if (redemptionsRes && redemptionsRes.ok && redemptionsRes.data != null) {
        const rawList = Array.isArray(redemptionsRes.data)
          ? redemptionsRes.data
          : Array.isArray(redemptionsRes.data.redemptions)
            ? redemptionsRes.data.redemptions
            : null;

        if (rawList) {
          const meta = !Array.isArray(redemptionsRes.data) ? redemptionsRes.data : {};
          const nextStatus = {
            running: true,
            mode: 'all-redemptions',
            port,
            url: baseUrl,
            broadcasterLogin: String(meta.broadcasterLogin || ''),
            eventSubConnected: typeof meta.eventSubConnected === 'boolean' ? meta.eventSubConnected : null,
            appVersion: String(meta.appVersion || meta.version || ''),
            message: 'Launched — Connected (All Redemptions)'
          };

          const normalized = rawList.map(normalizeRedemptionRecord);
          if (!this.initialized) {
            for (const rec of normalized) {
              this._rememberSeenId(rec.id);
            }
            this.initialized = true;
          } else {
            for (const rec of normalized) {
              if (!this.seenIds.has(rec.id)) {
                this._rememberSeenId(rec.id);
                if (this.config.enabled !== false) {
                  this.emit('alert', formatRedemptionAlert(rec, this.config));
                }
              }
            }
          }

          this._emitStatusIfChanged(nextStatus);
          return this.getStatus();
        }
      }

      // Step 2: If server responded (e.g. 404 on /api/redemptions), fall back to /overlay/state
      if (redemptionsRes && !redemptionsRes.ok) {
        let overlayRes = null;
        try {
          overlayRes = await this._fetchJsonWithTimeout(`${baseUrl}/overlay/state`);
        } catch (_) {
          overlayRes = null;
        }

        if (overlayRes && overlayRes.ok && overlayRes.data && Array.isArray(overlayRes.data.active)) {
          const activeItems = overlayRes.data.active;
          const nextStatus = {
            running: true,
            mode: 'overlay-state-fallback',
            port,
            url: baseUrl,
            activeCount: activeItems.length,
            queueCount: Number(overlayRes.data.queueCount) || 0,
            message: 'Launched — Fallback Mode (v0.1.9 active effects only)'
          };

          const currentSet = new Set();
          const newItems = [];
          for (const item of activeItems) {
            const fp = buildOverlayFingerprint(item);
            currentSet.add(fp);
            if (this.initialized && !this.activeFingerprints.has(fp)) {
              newItems.push(item);
            }
          }

          if (!this.initialized) {
            this.activeFingerprints = currentSet;
            this.initialized = true;
          } else {
            this.activeFingerprints = currentSet;
            if (this.config.enabled !== false) {
              for (const item of newItems) {
                const rec = normalizeRedemptionRecord({
                  id: `${buildOverlayFingerprint(item)}:${Date.now()}`,
                  rewardTitle: item.name,
                  viewerName: item.viewer,
                  userInput: item.comment || '',
                  cost: 0,
                  timestamp: Date.now()
                });
                this.emit('alert', formatRedemptionAlert(rec, this.config));
              }
            }
          }

          this._emitStatusIfChanged(nextStatus);
          return this.getStatus();
        }
      }

      // Step 3: Companion app is not running or unreachable
      this.initialized = false;
      this.activeFingerprints.clear();
      this._emitStatusIfChanged({
        running: false,
        mode: 'disconnected',
        port,
        url: baseUrl,
        message: 'Not Launched — Twitch Silly Rewards not detected'
      });
      return this.getStatus();
    } finally {
      this.inFlight = false;
    }
  }
}

module.exports = {
  DEFAULT_PORT,
  readSillyRewardsPort,
  resolveTargetPort,
  normalizeRedemptionRecord,
  formatRedemptionAlert,
  SillyRewardsConnector
};
