'use strict';

const DEFAULTS = {
  theme: 'system',
  mode: 'normal',
  searchEngine: 'duckduckgo',
  accent: 'laranja',
  home: {
    showClock: true,
    showFavorites: true,
    showRecent: false,
    wallpaper: 'paper'
  },
  shortcuts: [
    { label: 'DuckDuckGo', url: 'https://duckduckgo.com' },
    { label: 'Wikipedia', url: 'https://pt.wikipedia.org' },
    { label: 'GitHub', url: 'https://github.com' },
    { label: 'YouTube', url: 'https://www.youtube.com' }
  ],
  tabs: {
    suspendAfterMinutes: 15,
    restoreSession: true
  },
  privacy: {
    doNotTrack: true,
    adblock: true,
    httpsOnly: true,
    blockThirdPartyCookies: true,
    trimReferrer: true,
    clearOnExit: false
  },
  filters: {
    aiSites: false
  },
  downloads: {
    askWhereToSave: false
  }
};

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}
function clamp(n, min, max, fb) { n = Number(n); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb; }

function normalize(input) {
  const d = merge(DEFAULTS, isObj(input) ? input : {});
  const themes = ['light', 'dark', 'system'];
  const modes = ['normal', 'lite', 'glass'];
  const engines = ['duckduckgo', 'google', 'bing', 'brave'];
  const walls = ['paper', 'ink', 'dusk', 'sand'];
  return {
    theme: themes.includes(d.theme) ? d.theme : DEFAULTS.theme,
    mode: modes.includes(d.mode) ? d.mode : DEFAULTS.mode,
    searchEngine: engines.includes(d.searchEngine) ? d.searchEngine : DEFAULTS.searchEngine,
    accent: ['verde', 'azul', 'roxo', 'rosa', 'laranja', 'vermelho'].includes(d.accent) ? d.accent : 'laranja',
    home: {
      showClock: d.home.showClock !== false,
      showFavorites: d.home.showFavorites !== false,
      showRecent: d.home.showRecent === true,
      wallpaper: walls.includes(d.home.wallpaper) ? d.home.wallpaper : 'paper'
    },
    shortcuts: Array.isArray(d.shortcuts)
      ? d.shortcuts.filter(x => x && typeof x.label === 'string' && typeof x.url === 'string')
          .slice(0, 12).map(x => ({ label: x.label.slice(0, 40), url: x.url.slice(0, 2048) }))
      : DEFAULTS.shortcuts.map(x => ({ ...x })),
    tabs: {
      suspendAfterMinutes: clamp(d.tabs.suspendAfterMinutes, 0, 240, 15),
      restoreSession: d.tabs.restoreSession !== false
    },
    privacy: {
      doNotTrack: d.privacy.doNotTrack !== false,
      adblock: d.privacy.adblock !== false,
      httpsOnly: d.privacy.httpsOnly !== false,
      blockThirdPartyCookies: d.privacy.blockThirdPartyCookies !== false,
      trimReferrer: d.privacy.trimReferrer !== false,
      clearOnExit: d.privacy.clearOnExit === true
    },
    filters: {
      aiSites: Boolean(d.filters) && d.filters.aiSites === true
    },
    downloads: {
      askWhereToSave: d.downloads.askWhereToSave === true
    }
  };
}

module.exports = { DEFAULTS, normalize };
