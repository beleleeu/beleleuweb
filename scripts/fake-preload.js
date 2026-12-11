'use strict';
const tabs = [
  { id: 'tab-1', title: 'DuckDuckGo', url: 'https://duckduckgo.com', favicon: '', loading: false, suspended: false, isPrivate: false, active: false },
  { id: 'tab-2', title: 'GitHub', url: 'https://github.com/beleleeu', favicon: '', loading: false, suspended: false, isPrivate: false, active: true },
  { id: 'tab-3', title: 'Wikipédia', url: 'https://pt.wikipedia.org', favicon: '', loading: false, suspended: false, isPrivate: false, active: false },
  { id: 'tab-4', title: 'Nova aba', url: '', favicon: '', loading: false, suspended: false, isPrivate: false, active: false }
];
const state = {
  tabs, activeTabId: 'tab-2', canGoBack: true, canGoForward: false, loading: false,
  isPrivate: false, secure: true, url: 'https://github.com/beleleeu', title: 'GitHub', mode: 'normal', canRestore: true
};
const settings = {
  theme: 'light', effectiveTheme: 'light', mode: 'normal', searchEngine: 'duckduckgo',
  engines: { duckduckgo: { name: 'DuckDuckGo' }, google: { name: 'Google' } },
  home: { showClock: true, showFavorites: true, showRecent: false, wallpaper: 'paper' },
  shortcuts: [], tabs: { suspendAfterMinutes: 15, restoreSession: true },
  privacy: { doNotTrack: true, clearOnExit: false }, downloads: { askWhereToSave: false }
};
let stateCb = null;
window.beleleuweb = {
  onState: cb => { stateCb = cb; setTimeout(() => cb(state), 0); return () => {}; },
  onSettings: () => () => {},
  onDownloads: () => () => {},
  onDownloadStarted: () => () => {},
  onDownloadDone: () => () => {},
  newTab: async () => {}, newPrivateTab: async () => {}, closeTab: async () => {},
  activateTab: async () => {}, duplicateTab: async () => {}, moveTab: async () => {},
  restoreTab: async () => {}, tabMenu: async () => {}, suspendTab: async () => {},
  go: async () => {}, back: async () => {}, forward: async () => {}, reload: async () => {},
  stop: async () => {}, home: async () => {},
  setToolbarHeight: () => {}, hideViews: () => {}, toggleFullscreen: () => {},
  getSettings: async () => settings, setSettings: async () => settings, resetSettings: async () => settings,
  favorites: {
    list: async () => [
      { id: 'f1', url: 'https://github.com/beleleeu', title: 'beleleeu · GitHub' },
      { id: 'f2', url: 'https://duckduckgo.com', title: 'DuckDuckGo' }
    ],
    add: async () => [], update: async () => [], remove: async () => [], move: async () => []
  },
  history: { list: async () => [], remove: async () => [], clear: async () => [] },
  downloadsApi: {
    list: async () => [{ id: 'd1', filename: 'foto.zip', state: 'progressing', received: 30, total: 100, paused: false }],
    pause: async () => {}, resume: async () => {}, cancel: async () => {}, open: async () => {},
    show: async () => {}, clear: async () => [], remove: async () => []
  },
  clearData: async () => {}, memoryStats: async () => ({ totalBytes: 0, processCount: 4, tabCount: 4, suspendedCount: 0, perTab: [] }),
  version: async () => '1.0.0', openExternal: async () => {}
};
