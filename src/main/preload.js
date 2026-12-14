'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('overlayAPI', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  resetBounds: (target) => ipcRenderer.invoke('settings:reset-bounds', target),
  toggleLock: (target) => ipcRenderer.invoke('overlay:toggle-lock', target),
  getWindowBounds: (target) => ipcRenderer.invoke('overlay:get-bounds', target),
  setWindowBounds: (target, bounds) => ipcRenderer.invoke('overlay:set-bounds', target, bounds),
  reconnectAll: () => ipcRenderer.invoke('connectors:reconnect'),
  getConnectorStatus: () => ipcRenderer.invoke('connectors:get-status'),
  getLeaderboard: () => ipcRenderer.invoke('leaderboard:get'),
  resetLeaderboard: () => ipcRenderer.invoke('leaderboard:reset'),
  getViewers: () => ipcRenderer.invoke('viewers:get'),
  skipTts: () => ipcRenderer.invoke('tts:skip'),
  clearTts: () => ipcRenderer.invoke('tts:clear'),
  testTts: () => ipcRenderer.invoke('tts:test'),
  sendTestChat: () => ipcRenderer.invoke('test:chat'),
  sendTestAlert: (eventType) => ipcRenderer.invoke('test:alert', eventType),
  getSillyRewardsStatus: () => ipcRenderer.invoke('silly-rewards:get-status'),
  refreshSillyRewards: () => ipcRenderer.invoke('silly-rewards:refresh'),
  openSillyRewardsRepo: () => ipcRenderer.invoke('silly-rewards:open-repo'),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  reportIssue: () => ipcRenderer.invoke('updater:report-issue'),

  onSettingsChanged: (cb) => subscribe('settings:changed', cb),
  onChatMessage: (cb) => subscribe('chat:message', cb),
  onAlertEvent: (cb) => subscribe('alert:event', cb),
  onStatusChanged: (cb) => subscribe('connectors:status', cb),
  onSillyRewardsStatus: (cb) => subscribe('silly-rewards:status', cb),
  onLeaderboardChanged: (cb) => subscribe('leaderboard:changed', cb),
  onViewersChanged: (cb) => subscribe('viewers:changed', cb),
  onTtsCommand: (cb) => subscribe('tts:command', cb),
  onUpdaterProgress: (cb) => subscribe('updater:progress', cb)
});
