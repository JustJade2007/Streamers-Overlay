'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  globalShortcut,
  net,
  nativeImage,
  screen,
  shell,
  dialog
} = require('electron');

const { DEFAULT_SETTINGS, mergeSettings, deepMerge, deepClone } = require('../shared/defaults');
const { ConnectorManager } = require('../connectors/manager');
const { SillyRewardsConnector, formatRedemptionAlert } = require('../connectors/sillyRewards');
const {
  APP_ID,
  APP_NAME,
  GITHUB_REPO,
  RELEASE_MANIFEST_FILE,
  checkForVerifiedUpdate,
  detectPortableContext,
  downloadAndVerifyRelease,
  syncLauncherInstalledRecord,
  spawnWrappedJadeUpdater,
  spawnPowerShellDeferredSwap,
  buildIssueReportUrl
} = require('./jadeUpdater');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-transparent-visuals');
}

let hasInstanceLock = app.requestSingleInstanceLock({ version: app.getVersion() });

const ASSETS_ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');

let settingsWindow = null;
let chatWindow = null;
let alertsWindow = null;
let viewersWindow = null;
let tray = null;
let isQuitting = false;
let updateInProgress = false;
let currentSettings = deepClone(DEFAULT_SETTINGS);
let connectorManager = null;
let sillyRewardsConnector = null;
let saveBoundsTimers = {};

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    const filePath = getSettingsPath();
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      return mergeSettings(JSON.parse(raw));
    }
  } catch (err) {
    console.error('Failed to load settings, using defaults:', err.message);
  }
  return deepClone(DEFAULT_SETTINGS);
}

function saveSettings(settings) {
  const filePath = getSettingsPath();
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

function broadcast(channel, payload) {
  for (const win of [settingsWindow, chatWindow, alertsWindow, viewersWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function getAppIcon() {
  try {
    if (fs.existsSync(ASSETS_ICON)) {
      return nativeImage.createFromPath(ASSETS_ICON);
    }
  } catch (_) {}
  return undefined;
}

function clampBoundsToDisplays(bounds, minW = 220, minH = 140) {
  const raw = bounds || { x: 40, y: 100, width: 420, height: 400 };
  const width = Math.max(minW, Math.round(Number(raw.width) || 420));
  const height = Math.max(minH, Math.round(Number(raw.height) || 260));
  let x = Math.round(Number(raw.x) || 40);
  let y = Math.round(Number(raw.y) || 100);

  try {
    const displays = screen.getAllDisplays();
    if (displays.length > 0) {
      const visibleOnAny = displays.some((d) => {
        const wa = d.workArea;
        return x + width > wa.x + 40 && x < wa.x + wa.width - 40 &&
               y + height > wa.y + 40 && y < wa.y + wa.height - 40;
      });
      if (!visibleOnAny) {
        const primary = screen.getPrimaryDisplay().workArea;
        x = primary.x + 40;
        y = primary.y + 80;
      }
    }
  } catch (_) {}

  return { x, y, width, height };
}

function applyOverlayWindowState(win, overlayConfig) {
  if (!win || win.isDestroyed() || !overlayConfig) return;

  if (overlayConfig.enabled) {
    if (!win.isVisible()) win.showInactive();
  } else {
    if (win.isVisible()) win.hide();
  }

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (overlayConfig.locked) {
    if (process.platform === 'linux') {
      win.setIgnoreMouseEvents(true);
    } else {
      win.setIgnoreMouseEvents(true, { forward: true });
    }
    if (win.isFocused()) win.blur();
  } else {
    win.setIgnoreMouseEvents(false);
    if (overlayConfig.enabled) {
      win.moveTop();
      win.webContents.invalidate();
    }
  }
}

function createOverlayWindow(kind, htmlRelativePath, overlayConfig) {
  const minW = kind === 'viewersOverlay' ? 160 : 220;
  const minH = kind === 'viewersOverlay' ? 56 : 140;
  const bounds = clampBoundsToDisplays(overlayConfig.bounds, minW, minH);
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: minW,
    minHeight: minH,
    transparent: true,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    icon: getAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  win.removeMenu();
  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, '..', 'renderer', htmlRelativePath));

  win.once('ready-to-show', () => {
    applyOverlayWindowState(win, currentSettings[kind]);
    win.webContents.send('settings:changed', currentSettings);
  });

  win.webContents.on('did-finish-load', () => {
    applyOverlayWindowState(win, currentSettings[kind]);
    win.webContents.send('settings:changed', currentSettings);
  });

  win.on('closed', () => {
    if (kind === 'chatOverlay') chatWindow = null;
    if (kind === 'alertsOverlay') alertsWindow = null;
    if (kind === 'viewersOverlay') viewersWindow = null;
  });

  return win;
}

function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
    return settingsWindow;
  }

  settingsWindow = new BrowserWindow({
    width: 1060,
    height: 750,
    minWidth: 840,
    minHeight: 600,
    title: 'Stream Chat Overlay',
    backgroundColor: '#0d0f17',
    autoHideMenuBar: true,
    icon: getAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  settingsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'settings', 'index.html'));

  settingsWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      settingsWindow.hide();
    } else if (!tray) {
      isQuitting = true;
      app.quit();
    }
  });

  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });

  return settingsWindow;
}

async function fetchKickJson(url) {
  // Attempt 1: Chromium network stack via Electron net.fetch
  try {
    const res = await net.fetch(url, {
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      }
    });
    if (res.ok) {
      const text = await res.text();
      return JSON.parse(text);
    }
  } catch (_) {
    // Fall back to hidden BrowserWindow if blocked by Cloudflare
  }

  // Attempt 2: Hidden BrowserWindow fallback
  return new Promise((resolve, reject) => {
    let settled = false;
    const helperWin = new BrowserWindow({
      show: false,
      width: 400,
      height: 300,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    const cleanup = () => {
      clearTimeout(timer);
      if (!helperWin.isDestroyed()) {
        helperWin.destroy();
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Kick lookup timed out'));
    }, 15000);

    helperWin.webContents.on('did-finish-load', async () => {
      if (settled) return;
      try {
        const bodyText = await helperWin.webContents.executeJavaScript(
          'document.body ? document.body.innerText : ""'
        );
        const parsed = JSON.parse(bodyText);
        settled = true;
        cleanup();
        resolve(parsed);
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error(`Kick parse failed: ${err.message}`));
        }
      }
    });

    helperWin.webContents.on('did-fail-load', (_e, code, desc) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Kick load failed (${code}: ${desc})`));
    });

    helperWin.loadURL(url, {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    });
  });
}

function registerHotkey(accelerator) {
  globalShortcut.unregisterAll();
  const key = String(accelerator || '').trim();
  if (!key) return false;
  try {
    return globalShortcut.register(key, () => {
      toggleOverlayLock('all');
    });
  } catch (err) {
    console.warn('Could not register hotkey:', key, err.message);
    return false;
  }
}

function updateSettings(patch) {
  const previousHotkey = currentSettings.hotkey;
  currentSettings = mergeSettings(deepMerge(currentSettings, patch));
  saveSettings(currentSettings);

  if (currentSettings.hotkey !== previousHotkey) {
    registerHotkey(currentSettings.hotkey);
  }

  applyOverlayWindowState(chatWindow, currentSettings.chatOverlay);
  applyOverlayWindowState(alertsWindow, currentSettings.alertsOverlay);
  applyOverlayWindowState(viewersWindow, currentSettings.viewersOverlay);

  if (connectorManager) {
    connectorManager.applyPlatformSettings(currentSettings.platforms);
  }
  if (sillyRewardsConnector) {
    sillyRewardsConnector.applySettings(currentSettings.channelPointRedemptions);
  }

  broadcast('settings:changed', currentSettings);
  rebuildTrayMenu();
  return currentSettings;
}

function toggleOverlayLock(target = 'all') {
  if (target === 'chat') {
    return updateSettings({ chatOverlay: { locked: !currentSettings.chatOverlay.locked } });
  }
  if (target === 'alerts') {
    return updateSettings({ alertsOverlay: { locked: !currentSettings.alertsOverlay.locked } });
  }
  if (target === 'viewers') {
    return updateSettings({ viewersOverlay: { locked: !currentSettings.viewersOverlay.locked } });
  }
  const anyUnlocked =
    !currentSettings.chatOverlay.locked ||
    !currentSettings.alertsOverlay.locked ||
    !currentSettings.viewersOverlay.locked;
  const nextLocked = anyUnlocked;
  return updateSettings({
    chatOverlay: { locked: nextLocked },
    alertsOverlay: { locked: nextLocked },
    viewersOverlay: { locked: nextLocked }
  });
}

function rebuildTrayMenu() {
  if (!tray) return;
  const allLocked =
    currentSettings.chatOverlay.locked &&
    currentSettings.alertsOverlay.locked &&
    currentSettings.viewersOverlay.locked;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Open Settings',
      click: () => createSettingsWindow()
    },
    { type: 'separator' },
    {
      label: allLocked ? 'Unlock Overlays (Move / Resize)' : 'Lock Overlays (Click-Through)',
      click: () => toggleOverlayLock('all')
    },
    {
      label: 'Show Chat Overlay',
      type: 'checkbox',
      checked: currentSettings.chatOverlay.enabled,
      click: (item) => updateSettings({ chatOverlay: { enabled: item.checked } })
    },
    {
      label: 'Show Alerts Overlay',
      type: 'checkbox',
      checked: currentSettings.alertsOverlay.enabled,
      click: (item) => updateSettings({ alertsOverlay: { enabled: item.checked } })
    },
    {
      label: 'Show Viewer Count Overlay',
      type: 'checkbox',
      checked: currentSettings.viewersOverlay.enabled,
      click: (item) => updateSettings({ viewersOverlay: { enabled: item.checked } })
    },
    { type: 'separator' },
    {
      label: 'Enable TTS Bot',
      type: 'checkbox',
      checked: Boolean(currentSettings.tts?.enabled),
      click: (item) => updateSettings({ tts: { enabled: item.checked } })
    },
    {
      label: 'Skip / Clear TTS Queue',
      click: () => {
        if (chatWindow && !chatWindow.isDestroyed()) {
          chatWindow.webContents.send('tts:command', { action: 'clear' });
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Reconnect All Platforms',
      click: () => connectorManager?.reconnectAll(currentSettings.platforms)
    },
    { type: 'separator' },
    {
      label: 'Check for Updates',
      click: async () => {
        const res = await handleManualCheckUpdates();
        if (res && !res.updating && !res.delegated && res.message) {
          dialog.showMessageBox({
            type: res.ok ? 'info' : 'warning',
            title: APP_NAME,
            message: res.message
          }).catch(() => {});
        }
      }
    },
    {
      label: 'Report Issue',
      click: () => handleReportIssue()
    },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
}

function setupTray() {
  try {
    const icon = getAppIcon() || nativeImage.createEmpty();
    tray = new Tray(icon);
    tray.setToolTip('Stream Chat Overlay');
    if (process.platform === 'linux') {
      tray.on('click', () => createSettingsWindow());
    }
    tray.on('double-click', () => createSettingsWindow());
    rebuildTrayMenu();
  } catch (err) {
    tray = null;
    console.warn('System tray unavailable:', err.message);
  }
}

function getTargetWindowAndKey(target) {
  if (target === 'alerts') return { win: alertsWindow, key: 'alertsOverlay' };
  if (target === 'viewers') return { win: viewersWindow, key: 'viewersOverlay' };
  return { win: chatWindow, key: 'chatOverlay' };
}

function setupIpc() {
  ipcMain.handle('settings:get', () => currentSettings);

  ipcMain.handle('settings:update', (_event, patch) => updateSettings(patch));

  ipcMain.handle('settings:reset-bounds', (_event, target) => {
    const key = target === 'alerts'
      ? 'alertsOverlay'
      : target === 'viewers'
        ? 'viewersOverlay'
        : 'chatOverlay';
    const defBounds = deepClone(DEFAULT_SETTINGS[key].bounds);
    const { win } = getTargetWindowAndKey(target);
    if (win && !win.isDestroyed()) {
      win.setBounds(defBounds);
    }
    return updateSettings({ [key]: { bounds: defBounds } });
  });

  ipcMain.handle('overlay:toggle-lock', (_event, target) => toggleOverlayLock(target || 'all'));

  ipcMain.handle('overlay:get-bounds', (_event, target) => {
    const { win, key } = getTargetWindowAndKey(target);
    if (win && !win.isDestroyed()) {
      return win.getBounds();
    }
    return currentSettings[key].bounds;
  });

  ipcMain.handle('overlay:set-bounds', (_event, target, bounds) => {
    const { win, key } = getTargetWindowAndKey(target);
    if (!bounds || typeof bounds !== 'object') return null;

    const minW = target === 'viewers' ? 160 : 220;
    const minH = target === 'viewers' ? 56 : 140;
    const clean = {
      x: Math.round(Number(bounds.x) || 0),
      y: Math.round(Number(bounds.y) || 0),
      width: Math.max(minW, Math.round(Number(bounds.width) || 420)),
      height: Math.max(minH, Math.round(Number(bounds.height) || 260))
    };

    if (win && !win.isDestroyed()) {
      win.setBounds(clean);
    }

    currentSettings[key].bounds = clean;
    clearTimeout(saveBoundsTimers[key]);
    saveBoundsTimers[key] = setTimeout(() => {
      saveSettings(currentSettings);
      broadcast('settings:changed', currentSettings);
    }, 200);

    return clean;
  });

  ipcMain.handle('connectors:reconnect', () => {
    connectorManager?.reconnectAll(currentSettings.platforms);
    return connectorManager?.getState();
  });

  ipcMain.handle('connectors:get-status', () => {
    return connectorManager ? connectorManager.getState() : { statuses: {}, logs: [] };
  });

  ipcMain.handle('leaderboard:get', () => {
    return connectorManager ? connectorManager.getLeaderboard() : [];
  });

  ipcMain.handle('leaderboard:reset', () => {
    connectorManager?.resetLeaderboard();
    return [];
  });

  ipcMain.handle('viewers:get', () => {
    return connectorManager ? connectorManager.getViewers() : { platforms: {}, total: 0 };
  });

  ipcMain.handle('tts:skip', () => {
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('tts:command', { action: 'skip' });
    }
    return true;
  });

  ipcMain.handle('tts:clear', () => {
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('tts:command', { action: 'clear' });
    }
    return true;
  });

  ipcMain.handle('tts:test', () => {
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('tts:command', { action: 'test' });
    }
    return true;
  });

  ipcMain.handle('test:chat', () => {
    const preview = {
      id: `preview-${Date.now()}`,
      platform: 'twitch',
      username: 'preview_test',
      displayName: 'Preview Test',
      color: '#a855f7',
      badges: ['vip', 'sub'],
      message: 'Overlay preview message — layout, icons, and sound test.',
      isAction: false,
      isPreview: true,
      timestamp: Date.now()
    };
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('chat:message', preview);
    }
    return preview;
  });

  ipcMain.handle('test:alert', (_event, eventType = 'follow') => {
    if (eventType === 'channel_points') {
      const preview = formatRedemptionAlert(
        {
          id: `preview-${Date.now()}`,
          rewardTitle: 'Hydrate',
          cost: 500,
          viewerName: 'Preview Test',
          viewerLogin: 'preview_test',
          userInput: 'Stay hydrated!',
          timestamp: Date.now()
        },
        currentSettings.channelPointRedemptions
      );
      if (alertsWindow && !alertsWindow.isDestroyed()) {
        alertsWindow.webContents.send('alert:event', preview);
      }
      return preview;
    }

    const labels = {
      follow: 'Followed the channel',
      sub: 'Subscribed (Tier 1)',
      gift_sub: 'Gifted 5 subscriptions',
      donation: 'Sent 500 Bits',
      raid: 'Raided with 42 viewers'
    };
    const preview = {
      id: `preview-alert-${Date.now()}`,
      platform: 'twitch',
      type: eventType,
      username: 'preview_test',
      displayName: 'Preview Test',
      detail: labels[eventType] || 'Event Preview',
      message: eventType === 'sub' || eventType === 'donation' ? 'Keep up the great stream!' : '',
      value: 0,
      timestamp: Date.now()
    };
    if (alertsWindow && !alertsWindow.isDestroyed()) {
      alertsWindow.webContents.send('alert:event', preview);
    }
    return preview;
  });

  ipcMain.handle('silly-rewards:get-status', () => {
    return sillyRewardsConnector
      ? sillyRewardsConnector.getStatus()
      : { running: false, mode: 'disconnected', port: 8765, message: 'Not Launched — Twitch Silly Rewards not detected' };
  });

  ipcMain.handle('silly-rewards:refresh', async () => {
    if (!sillyRewardsConnector) {
      return { running: false, mode: 'disconnected', port: 8765, message: 'Not Launched — Twitch Silly Rewards not detected' };
    }
    return await sillyRewardsConnector.pollNow();
  });

  ipcMain.handle('silly-rewards:open-repo', async () => {
    await shell.openExternal('https://github.com/JustJade2007/twitchsillyrewards');
    return true;
  });

  ipcMain.handle('app:get-version', () => app.getVersion());

  ipcMain.handle('updater:check', () => handleManualCheckUpdates());

  ipcMain.handle('updater:report-issue', () => handleReportIssue());

  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
  });
}

function createUpdateProgressWindow(currentVersion, targetVersion) {
  const win = new BrowserWindow({
    width: 420,
    height: 170,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    backgroundColor: '#0d0f17',
    icon: getAppIcon(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'updater', 'index.html'));
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
      win.webContents.send('updater:progress', {
        versionLabel: `v${currentVersion} -> v${targetVersion}`,
        status: `Downloading verified update v${targetVersion}...`,
        progress: 0
      });
    }
  });
  return win;
}

async function applyVerifiedUpdate(ctx, latestRelease) {
  if (process.platform !== 'win32') {
    throw new Error('In-app self-update is only supported on Windows.');
  }

  if (ctx.hasJadeUpdater && ctx.hasWrappedManifest) {
    spawnWrappedJadeUpdater(ctx);
    isQuitting = true;
    app.exit(0);
    return { updated: true };
  }

  let progressWin = null;
  try {
    progressWin = createUpdateProgressWindow(app.getVersion(), latestRelease.manifest.version);
    const stagingDir = path.join(
      os.tmpdir(),
      'JadeStaging',
      `${Date.now()}-${Math.random().toString(16).slice(2)}`
    );

    await downloadAndVerifyRelease(latestRelease, stagingDir, {
      fetchFn: net.fetch,
      onProgress: (p) => {
        if (progressWin && !progressWin.isDestroyed()) {
          progressWin.webContents.send('updater:progress', {
            versionLabel: `v${app.getVersion()} -> v${latestRelease.manifest.version}`,
            status: `Downloading verified update v${latestRelease.manifest.version} (${Math.round(p * 100)}%)...`,
            progress: p
          });
        }
      }
    });

    if (progressWin && !progressWin.isDestroyed()) {
      progressWin.webContents.send('updater:progress', {
        versionLabel: `v${app.getVersion()} -> v${latestRelease.manifest.version}`,
        status: 'Applying verified update and relaunching...',
        progress: 1
      });
    }

    syncLauncherInstalledRecord({
      appId: APP_ID,
      appDir: ctx.appDir,
      version: latestRelease.manifest.version,
      sha256: latestRelease.manifest.sha256
    });

    const updateReceipts = fs.existsSync(path.join(ctx.appDir, RELEASE_MANIFEST_FILE));
    spawnPowerShellDeferredSwap({
      stagingDir,
      appDir: ctx.appDir,
      exePath: ctx.exePath,
      executableName: latestRelease.manifest.executableName,
      waitPid: process.pid,
      updateReceipts
    });

    if (progressWin && !progressWin.isDestroyed()) {
      progressWin.close();
    }
    isQuitting = true;
    app.exit(0);
    return { updated: true };
  } catch (err) {
    if (progressWin && !progressWin.isDestroyed()) {
      progressWin.close();
    }
    throw err;
  }
}

async function runAutomaticUpdateIfExpired() {
  if (updateInProgress) return { updated: false };
  updateInProgress = true;
  try {
    const ctx = detectPortableContext();
    if (!ctx.isPortable) {
      return { updated: false, reason: 'not-portable' };
    }

    const check = await checkForVerifiedUpdate({
      currentVersion: app.getVersion(),
      timeoutMs: 2500,
      fetchFn: net.fetch
    });

    if (!check.updateAvailable || !check.latestRelease) {
      return { updated: false };
    }

    return await applyVerifiedUpdate(ctx, check.latestRelease);
  } catch (err) {
    console.warn('Automatic startup update check failed:', err.message);
    return { updated: false, error: err.message };
  } finally {
    updateInProgress = false;
  }
}

async function handleManualCheckUpdates() {
  if (updateInProgress) {
    return { ok: false, message: 'Update check already in progress.' };
  }

  updateInProgress = true;
  try {
    const ctx = detectPortableContext();
    if (ctx.isPortable && ctx.hasJadeUpdater && ctx.hasWrappedManifest) {
      spawnWrappedJadeUpdater(ctx, ['--check']);
      return { ok: true, delegated: true, message: 'Opened Jade Updater.' };
    }

    const check = await checkForVerifiedUpdate({
      currentVersion: app.getVersion(),
      timeoutMs: 8000,
      fetchFn: net.fetch
    });

    if (!check.success) {
      return {
        ok: false,
        message: 'Could not check for updates (offline or GitHub unavailable).'
      };
    }

    if (!check.updateAvailable || !check.latestRelease) {
      return {
        ok: true,
        updateAvailable: false,
        message: `Up to date (v${app.getVersion()}).`
      };
    }

    if (ctx.isPortable) {
      await applyVerifiedUpdate(ctx, check.latestRelease);
      return {
        ok: true,
        updating: true,
        message: `Updating to v${check.latestRelease.manifest.version}...`
      };
    }

    await shell.openExternal(check.latestRelease.release.htmlUrl);
    return {
      ok: true,
      updateAvailable: true,
      message: `v${check.latestRelease.manifest.version} available on GitHub.`
    };
  } catch (err) {
    return {
      ok: false,
      message: `Update failed: ${err.message}`
    };
  } finally {
    updateInProgress = false;
  }
}

async function handleReportIssue() {
  try {
    const ctx = detectPortableContext();
    if (ctx.hasJadeUpdater) {
      spawnWrappedJadeUpdater(ctx, [
        '--report-issue',
        '--repo', GITHUB_REPO,
        '--app', APP_NAME,
        '--version', app.getVersion()
      ]);
      return { ok: true };
    }

    await shell.openExternal(buildIssueReportUrl({ version: app.getVersion() }));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

app.on('second-instance', (_event, _argv, _cwd, additionalData) => {
  if (additionalData?.version && additionalData.version !== app.getVersion()) {
    isQuitting = true;
    app.quit();
    return;
  }
  createSettingsWindow();
});

function startApp() {
  currentSettings = loadSettings();
  saveSettings(currentSettings);

  connectorManager = new ConnectorManager({ fetchKickJson });
  connectorManager.on('chat', (msg) => {
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('chat:message', msg);
    }
  });
  connectorManager.on('alert', (evt) => {
    if (alertsWindow && !alertsWindow.isDestroyed()) {
      alertsWindow.webContents.send('alert:event', evt);
    }
  });
  connectorManager.on('status', (state) => {
    broadcast('connectors:status', state);
  });
  connectorManager.on('leaderboard', (board) => {
    broadcast('leaderboard:changed', board);
  });
  connectorManager.on('viewers', (data) => {
    broadcast('viewers:changed', data);
  });

  setupIpc();
  createSettingsWindow();
  chatWindow = createOverlayWindow('chatOverlay', 'chat-overlay/index.html', currentSettings.chatOverlay);
  alertsWindow = createOverlayWindow('alertsOverlay', 'alerts-overlay/index.html', currentSettings.alertsOverlay);
  viewersWindow = createOverlayWindow('viewersOverlay', 'viewers-overlay/index.html', currentSettings.viewersOverlay);
  setupTray();
  registerHotkey(currentSettings.hotkey);

  connectorManager.applyPlatformSettings(currentSettings.platforms);

  sillyRewardsConnector = new SillyRewardsConnector();
  sillyRewardsConnector.on('alert', (evt) => {
    if (currentSettings.channelPointRedemptions?.enabled !== false && alertsWindow && !alertsWindow.isDestroyed()) {
      alertsWindow.webContents.send('alert:event', evt);
    }
  });
  sillyRewardsConnector.on('status', (status) => {
    broadcast('silly-rewards:status', status);
  });
  sillyRewardsConnector.applySettings(currentSettings.channelPointRedemptions);
  sillyRewardsConnector.start();
}

app.whenReady().then(async () => {
  if (hasInstanceLock) {
    const updateRes = await runAutomaticUpdateIfExpired();
    if (updateRes.updated) return;
    startApp();
    return;
  }

  // Wait briefly in case a different-version instance just exited to hand over the lock
  setTimeout(async () => {
    hasInstanceLock = app.requestSingleInstanceLock({ version: app.getVersion() });
    if (!hasInstanceLock) {
      app.quit();
      return;
    }
    const updateRes = await runAutomaticUpdateIfExpired();
    if (updateRes.updated) return;
    startApp();
  }, 600);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  connectorManager?.disconnectAll();
  sillyRewardsConnector?.stop();
});

app.on('window-all-closed', () => {
  if (isQuitting) app.quit();
});
