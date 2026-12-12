'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('aegis', {
  platform: process.platform,
  window: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
    close: () => ipcRenderer.send('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
    onMaximizedChange: (callback) => subscribe('win:maximized-change', callback),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch) => ipcRenderer.invoke('settings:update', patch),
    onBlockerStatus: (callback) => subscribe('blocker:status', callback),
  },
  blocker: {
    onBlocked: (callback) => subscribe('blocker:blocked', callback),
  },
  tabs: {
    onOpenUrl: (callback) => subscribe('tabs:open-url', callback),
  },
  passwords: {
    list: () => ipcRenderer.invoke('passwords:list'),
    forSite: (host) => ipcRenderer.invoke('passwords:for-site', host),
    save: (entry) => ipcRenderer.invoke('passwords:save', entry),
    remove: (id) => ipcRenderer.invoke('passwords:delete', id),
    import: (csv) => ipcRenderer.invoke('passwords:import', csv),
    fill: (payload) => ipcRenderer.invoke('passwords:fill', payload),
    onChange: (callback) => subscribe('passwords:changed', callback),
  },
  private: {
    clear: () => ipcRenderer.invoke('private:clear'),
  },
  updates: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.send('update:install'),
    onProgress: (callback) => subscribe('update:progress', callback),
    onReady: (callback) => subscribe('update:ready', callback),
  },
  app: {
    onShortcut: (callback) => subscribe('app:shortcut', callback),
    openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
    quit: () => ipcRenderer.send('app:quit'),
  },
});
