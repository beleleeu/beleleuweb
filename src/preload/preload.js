'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function on(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('beleleuweb', {
  /* events */
  onState: callback => on('browser:state', callback),
  onSettings: callback => on('settings:changed', callback),
  onDownloads: callback => on('downloads:update', callback),
  onDownloadStarted: callback => on('downloads:started', callback),
  onDownloadDone: callback => on('downloads:done', callback),

  /* tabs */
  newTab: url => ipcRenderer.invoke('tab:new', url),
  newPrivateTab: () => ipcRenderer.invoke('tab:new-private'),
  closeTab: id => ipcRenderer.invoke('tab:close', id),
  activateTab: id => ipcRenderer.invoke('tab:activate', id),
  duplicateTab: id => ipcRenderer.invoke('tab:duplicate', id),
  moveTab: (id, toIndex) => ipcRenderer.invoke('tab:move', { id, toIndex }),
  restoreTab: () => ipcRenderer.invoke('tab:restore'),
  tabMenu: id => ipcRenderer.invoke('tab:menu', id),
  suspendTab: id => ipcRenderer.invoke('tab:suspend', id),

  /* navigation */
  go: address => ipcRenderer.invoke('nav:go', address),
  back: () => ipcRenderer.invoke('nav:back'),
  forward: () => ipcRenderer.invoke('nav:forward'),
  reload: () => ipcRenderer.invoke('nav:reload'),
  stop: () => ipcRenderer.invoke('nav:stop'),
  home: () => ipcRenderer.invoke('nav:home'),

  /* ui */
  setToolbarHeight: height => ipcRenderer.invoke('ui:toolbar-height', height),
  hideViews: hidden => ipcRenderer.invoke('ui:hide-views', hidden),
  toggleFullscreen: () => ipcRenderer.invoke('ui:toggle-fullscreen'),

  /* settings */
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: patch => ipcRenderer.invoke('settings:set', patch),
  resetSettings: () => ipcRenderer.invoke('settings:reset'),

  /* favorites */
  favorites: {
    list: () => ipcRenderer.invoke('favorites:list'),
    add: payload => ipcRenderer.invoke('favorites:add', payload),
    update: payload => ipcRenderer.invoke('favorites:update', payload),
    remove: id => ipcRenderer.invoke('favorites:remove', id),
    move: (id, toIndex) => ipcRenderer.invoke('favorites:move', { id, toIndex })
  },

  /* history */
  history: {
    list: payload => ipcRenderer.invoke('history:list', payload),
    remove: url => ipcRenderer.invoke('history:remove', url),
    clear: () => ipcRenderer.invoke('history:clear')
  },

  /* downloads */
  downloadsApi: {
    list: () => ipcRenderer.invoke('downloads:list'),
    pause: id => ipcRenderer.invoke('downloads:pause', id),
    resume: id => ipcRenderer.invoke('downloads:resume', id),
    cancel: id => ipcRenderer.invoke('downloads:cancel', id),
    open: id => ipcRenderer.invoke('downloads:open', id),
    show: id => ipcRenderer.invoke('downloads:show', id),
    clear: () => ipcRenderer.invoke('downloads:clear'),
    remove: id => ipcRenderer.invoke('downloads:remove', id)
  },

  /* misc */
  clearData: options => ipcRenderer.invoke('privacy:clear', options),
  memoryStats: () => ipcRenderer.invoke('memory:stats'),
  version: () => ipcRenderer.invoke('app:version'),
  openExternal: url => ipcRenderer.invoke('app:open-external', url)
});
