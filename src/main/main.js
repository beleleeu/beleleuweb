'use strict';

const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  session,
  Menu,
  dialog,
  shell,
  clipboard,
  nativeTheme,
  net,
  protocol
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { JsonStore } = require('./store');
const { resolveAddress, isWebUrl, SEARCH_ENGINES } = require('./address');
const { normalize, DEFAULTS } = require('./settings');
const { Vault, generate: generatePassword } = require('./vault');
const { getDomain } = require('tldts');
const { ElectronBlocker, fromElectronDetails } = require('@ghostery/adblocker-electron');

const HOME_PATH = path.join(__dirname, '../renderer/home.html');
const HOME_URL = pathToFileURL(HOME_PATH).href;
const ERROR_URL = pathToFileURL(path.join(__dirname, '../renderer/error.html')).href;
const VIBE_URL = pathToFileURL(path.join(__dirname, '../renderer/vibe.html')).href;
const vibe = require('./vibe');
const vibeAllowed = new Set();
const PRIVATE_PARTITION = 'beleleu-private';
const HISTORY_LIMIT = 3000;
const SUSPEND_SCAN_MS = 30000;

let win = null;
let tabs = [];
let activeTabId = null;
let nextId = 1;
let toolbarHeight = 84;
let viewsHidden = false;
let closedStack = [];
let downloads = [];
const downloadItems = new Map();
let downloadSeq = 1;
let quitting = false;
let suspendTimer = null;

const settingsStore = new JsonStore(null, DEFAULTS);
const historyStore = new JsonStore(null, { items: [] });
const favoritesStore = new JsonStore(null, { items: [] });
const downloadsStore = new JsonStore(null, { items: [] });
const sessionStore = new JsonStore(null, { lastTabs: [], lastActive: 0 });

/* helpers */

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function isHome(url) {
  if (!url) return true;
  return url === HOME_URL || url.startsWith(`${HOME_URL}?`) || url === 'beleleu://home';
}

function isErrorPage(url) {
  return typeof url === 'string' && url.startsWith(ERROR_URL);
}

function isVibePage(url) {
  return typeof url === 'string' && url.startsWith(VIBE_URL);
}

function logicalUrl(url) {
  if (!isErrorPage(url) && !isVibePage(url)) return url;
  try {
    return new URL(url).searchParams.get('u') || '';
  } catch {
    return '';
  }
}

function displayUrl(url) {
  if (!url || isHome(url)) return '';
  return url;
}

function currentTab() {
  return tabs.find(tab => tab.id === activeTabId) || null;
}

function getSettings() {
  return normalize(settingsStore.get());
}

function effectiveTheme() {
  const t = getSettings().theme;
  if (t === 'dark') return 'dark';
  if (t === 'light') return 'light';
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
}

function homeUrl() {
  const s = getSettings();
  const params = new URLSearchParams();
  params.set('theme', effectiveTheme());
  params.set('clock', s.home.showClock ? '1' : '0');
  params.set('wallpaper', s.home.wallpaper || 'paper');
  params.set('accent', s.accent || 'laranja');
  params.set('glass', s.mode === 'glass' ? '1' : '0');
  params.set('engine', (SEARCH_ENGINES[s.searchEngine] || SEARCH_ENGINES.duckduckgo).url);
  params.set('sc', JSON.stringify(s.shortcuts.filter(x => isWebUrl(x.url))));
  return `${HOME_URL}?${params.toString()}`;
}

/* settings */

function publicSettings() {
  return { ...getSettings(), effectiveTheme: effectiveTheme(), engines: SEARCH_ENGINES };
}

function isGlass() {
  return getSettings().mode === 'glass';
}

function applyWindowMaterial() {
  if (!win || win.isDestroyed()) return;
  const glass = isGlass();
  try {
    win.setBackgroundMaterial(glass ? 'acrylic' : 'none');
  } catch (error) {
    console.error('material', error.message);
  }
  win.setBackgroundColor(glass ? '#00000000' : effectiveTheme() === 'dark' ? '#000000' : '#f5f5f3');
  try {
    const dark = effectiveTheme() === 'dark';
    win.setTitleBarOverlay({ color: glass ? '#00000000' : dark ? '#000000' : '#efefec', symbolColor: dark ? '#e8e8e8' : '#1a1a1a', height: 40 });
  } catch {}
}

function syncViewBackground(tab) {
  if (!tab || !tab.view) return;
  let url = '';
  try {
    url = tab.view.webContents.getURL();
  } catch {}
  const home = isHome(url);
  const dark = effectiveTheme() === 'dark';
  let color = '#ffffff';
  if (home) color = isGlass() ? '#00000000' : dark ? '#000000' : '#f3f3f1';
  tab.view.setBackgroundColor(color);
}

/* bloqueador de anúncios (listas do uBlock Origin, EasyList e EasyPrivacy) */

let blocker = null;
let blockerLoading = null;
let blockerActive = false;

async function applyAdblock() {
  const want = getSettings().privacy.adblock !== false;
  if (!want) {
    blockerActive = false;
    return;
  }
  if (blockerActive) return;
  try {
    if (!blocker) {
      if (!blockerLoading) {
        const cache = path.join(app.getPath('userData'), 'adblock-engine.bin');
        blockerLoading = ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
          path: cache,
          read: fs.promises.readFile,
          write: fs.promises.writeFile
        });
      }
      blocker = await blockerLoading;
    }
    blockerActive = getSettings().privacy.adblock !== false;
  } catch (error) {
    blockerLoading = null;
    console.error('adblock', error.message);
  }
}

/* portão de requisições: HTTPS-only + bloqueio de anúncios/rastreadores */

const upgradedHosts = new Set();
const httpAllowedHosts = new Set();

function isLocalHost(host) {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
    host === '[::1]' ||
    !host.includes('.')
  );
}

function requestGate(details, callback) {
  try {
    const privacy = getSettings().privacy;
    if (details.resourceType === 'mainFrame') {
      const u = new URL(details.url);
      if (privacy.httpsOnly !== false && u.protocol === 'http:' && !isLocalHost(u.hostname) && !httpAllowedHosts.has(u.hostname)) {
        upgradedHosts.add(u.hostname);
        u.protocol = 'https:';
        if (u.port === '80') u.port = '';
        return callback({ redirectURL: u.href });
      }
      return callback({});
    }
    if (blockerActive && blocker) {
      const request = fromElectronDetails(details);
      if (request.type === 'other') request.guessTypeOfRequest();
      if (blocker.match(request).match) return callback({ cancel: true });
    }
  } catch {}
  callback({});
}

function isThirdParty(details) {
  if (details.resourceType === 'mainFrame' || !details.referrer) return false;
  try {
    const a = getDomain(new URL(details.url).hostname) || new URL(details.url).hostname;
    const b = getDomain(new URL(details.referrer).hostname) || new URL(details.referrer).hostname;
    return a !== b;
  } catch {
    return false;
  }
}

function applySettingsSideEffects() {
  applyAdblock();
  nativeTheme.themeSource = getSettings().theme;
  applyWindowMaterial();
  for (const tab of tabs) syncViewBackground(tab);
  configureSession(session.defaultSession);
  try {
    configureSession(session.fromPartition(PRIVATE_PARTITION));
  } catch {}
}

function setSettings(patch) {
  const next = normalize({ ...getSettings(), ...(patch || {}) });
  settingsStore.data = next;
  settingsStore.saveSoon();
  applySettingsSideEffects();
  refreshHomeTabs();
  publish();
  send('settings:changed', publicSettings());
  return publicSettings();
}

function refreshHomeTabs() {
  for (const tab of tabs) {
    if (!tab.view) continue;
    let url = '';
    try {
      url = tab.view.webContents.getURL();
    } catch {}
    if (isHome(url)) loadInTab(tab, homeUrl());
  }
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function configureSession(ses) {
  if (!ses || ses.__beleleuConfigured) return;
  ses.__beleleuConfigured = true;

  const SAFE = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock']);
  const ASKABLE = new Set(['media', 'geolocation', 'notifications', 'midi', 'clipboard-read']);
  const LABEL = {
    media: 'usar câmera ou microfone',
    geolocation: 'saber sua localização',
    notifications: 'enviar notificações',
    midi: 'usar dispositivos MIDI',
    'clipboard-read': 'ler a área de transferência'
  };

  ses.setPermissionCheckHandler((_wc, permission) => SAFE.has(permission));

  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    if (SAFE.has(permission)) return callback(true);
    if (!ASKABLE.has(permission)) return callback(false);
    const origin = _wc && typeof _wc.getURL === 'function' ? originOf(_wc.getURL()) : '';
    if (!origin || origin === 'null' || !win || win.isDestroyed()) return callback(false);
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Permitir', 'Bloquear'],
      defaultId: 1,
      cancelId: 1,
      title: 'Permissão do site',
      message: `${origin} quer ${LABEL[permission] || permission}.`,
      detail: 'Você pode mudar essa escolha a qualquer momento.',
      noLink: true
    });
    callback(choice === 0);
  });

  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, requestGate);

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const privacy = getSettings().privacy;
    const headers = { ...details.requestHeaders };
    if (privacy.doNotTrack) {
      headers.DNT = '1';
      headers['Sec-GPC'] = '1';
    }
    if (privacy.trimReferrer !== false && headers.Referer) {
      try {
        const from = new URL(headers.Referer);
        const to = new URL(details.url);
        if (from.origin !== to.origin) headers.Referer = from.origin + '/';
      } catch {}
    }
    if (privacy.blockThirdPartyCookies !== false && headers.Cookie && isThirdParty(details)) delete headers.Cookie;
    callback({ requestHeaders: headers });
  });

  ses.webRequest.onHeadersReceived((details, callback) => {
    if (getSettings().privacy.blockThirdPartyCookies !== false && isThirdParty(details)) {
      const headers = { ...details.responseHeaders };
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === 'set-cookie') delete headers[key];
      }
      return callback({ responseHeaders: headers });
    }
    callback({});
  });

  ses.on('will-download', handleDownload);
}

/* downloads */

function publishDownloads() {
  send('downloads:update', downloads.slice(0, 100));
}

function upsertDownload(record) {
  const i = downloads.findIndex(d => d.id === record.id);
  if (i === -1) downloads.unshift({ ...record });
  else downloads[i] = { ...downloads[i], ...record };
  downloads = downloads.slice(0, 200);
  downloadsStore.set('items', downloads);
  publishDownloads();
}

function handleDownload(_event, item) {
  const s = getSettings();
  const id = `dl-${Date.now().toString(36)}-${++downloadSeq}`;
  const filename = item.getFilename();
  let savePath = path.join(app.getPath('downloads'), filename);

  if (s.downloads.askWhereToSave) {
    const choice = dialog.showSaveDialogSync(win, { title: 'Salvar arquivo', defaultPath: savePath });
    if (!choice) {
      item.cancel();
      return;
    }
    savePath = choice;
  }
  if (/\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|js|jse|wsf|hta|jar|lnk|reg|dll|msix|appx)$/i.test(filename) && win && !win.isDestroyed()) {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Cancelar', 'Baixar mesmo assim'],
      defaultId: 0,
      cancelId: 0,
      title: 'Arquivo executável',
      message: `${filename} pode executar código no seu computador.`,
      detail: `Origem: ${originOf(item.getURL()) || item.getURL()}\nBaixe somente de fontes em que você confia.`,
      noLink: true
    });
    if (choice !== 1) {
      item.cancel();
      return;
    }
  }
  item.setSavePath(savePath);

  const record = {
    id,
    filename,
    url: item.getURL(),
    savePath,
    state: 'progressing',
    received: 0,
    total: item.getTotalBytes() || 0,
    paused: false,
    startedAt: Date.now(),
    finishedAt: null
  };
  upsertDownload(record);
  downloadItems.set(id, item);
  send('downloads:started', { id, filename });

  const sync = () => {
    record.received = item.getReceivedBytes();
    record.total = item.getTotalBytes() || record.total;
    record.paused = item.isPaused();
    upsertDownload(record);
  };

  item.on('updated', (_e, state) => {
    if (state === 'interrupted' || state === 'progressing') {
      record.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      sync();
    }
  });
  item.once('done', (_e, state) => {
    record.received = item.getReceivedBytes();
    record.total = item.getTotalBytes() || record.total || record.received;
    record.state = state;
    record.paused = false;
    record.finishedAt = Date.now();
    record.savePath = item.getSavePath() || record.savePath;
    upsertDownload(record);
    downloadItems.delete(id);
    send('downloads:done', { id, state });
  });
}
/* history */

function addHistoryEntry(entry) {
  if (!entry || !entry.url) return;
  const url = String(entry.url);
  if (isHome(url) || url.startsWith('file:') || url.startsWith('about:') || url.startsWith('beleleu:')) return;
  let items = Array.isArray(historyStore.get('items')) ? historyStore.get('items') : [];
  const record = { url, title: String(entry.title || url).slice(0, 240), at: Date.now() };
  if (items.length && items[0].url === record.url && record.at - items[0].at < 15000) items[0] = record;
  else items.unshift(record);
  if (items.length > HISTORY_LIMIT) items = items.slice(0, HISTORY_LIMIT);
  historyStore.set('items', items);
}

function listHistory(query = '', limit = 200) {
  const items = Array.isArray(historyStore.get('items')) ? historyStore.get('items') : [];
  const q = String(query || '').trim().toLowerCase();
  const src = q
    ? items.filter(it => (it.title || '').toLowerCase().includes(q) || (it.url || '').toLowerCase().includes(q))
    : items;
  return src.slice(0, limit);
}

/* favorites */

function listFavorites() {
  const items = Array.isArray(favoritesStore.get('items')) ? favoritesStore.get('items') : [];
  return items;
}

function saveFavorites(items) {
  favoritesStore.set('items', items.slice(0, 500));
}

/* state */

function publish() {
  if (!win || win.isDestroyed()) return;
  const active = currentTab();
  const wc = active && active.view ? active.view.webContents : null;
  let canGoBack = false;
  let canGoForward = false;
  if (wc) {
    try {
      const nh = wc.navigationHistory;
      canGoBack = nh ? nh.canGoBack() : wc.canGoBack();
      canGoForward = nh ? nh.canGoForward() : wc.canGoForward();
    } catch {}
  }
  send('browser:state', {
    tabs: tabs.map(tab => ({
      id: tab.id,
      title: tab.title || 'Nova aba',
      url: displayUrl(tab.realUrl || tab.url),
      favicon: tab.favicon || '',
      loading: Boolean(tab.loading),
      suspended: Boolean(tab.suspended),
      isPrivate: Boolean(tab.isPrivate),
      active: tab.id === activeTabId
    })),
    activeTabId,
    canGoBack,
    canGoForward,
    loading: Boolean(active && active.loading),
    isPrivate: Boolean(active && active.isPrivate),
    secure: Boolean(active && String(active.realUrl || '').startsWith('https://')),
    url: active ? displayUrl(active.realUrl || active.url) : '',
    title: active ? (active.title || 'beleleuweb') : 'beleleuweb',
    mode: getSettings().mode,
    canRestore: closedStack.length > 0
  });
}

/* layout */

function layoutViews() {
  if (!win || win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  for (const tab of tabs) {
    if (!tab.view) continue;
    const visible = tab.id === activeTabId && !viewsHidden;
    tab.view.setVisible(visible);
    if (visible) {
      tab.view.setBounds({
        x: 0,
        y: toolbarHeight,
        width,
        height: Math.max(0, height - toolbarHeight)
      });
    }
  }
}

function setViewsHidden(hidden) {
  viewsHidden = Boolean(hidden);
  layoutViews();
}

function setToolbarHeight(value) {
  const next = Math.max(56, Math.min(220, Math.round(Number(value) || 96)));
  if (next === toolbarHeight) return;
  toolbarHeight = next;
  layoutViews();
}

/* tabs */

function attachView(tab) {
  const base = {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    backgroundThrottling: true,
    spellcheck: getSettings().mode !== 'lite'
  };
  const options = tab.isPrivate
    ? { webPreferences: { ...base, partition: PRIVATE_PARTITION } }
    : { webPreferences: base };
  const view = new WebContentsView(options);
  tab.view = view;
  syncViewBackground(tab);
  tab.suspended = false;
  tab.crashed = false;
  win.contentView.addChildView(view);
  wireView(tab);
  return view;
}

function wireView(tab) {
  const wc = tab.view.webContents;

  wc.setWindowOpenHandler(({ url }) => {
    const target = resolveAddress(url, { homeUrl: homeUrl(), engine: getSettings().searchEngine });
    createTab(target, { private: tab.isPrivate, activate: true });
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, url) => {
    let bw = null;
    try { bw = new URL(url); } catch {}
    if (bw && bw.protocol === 'bw:' && (bw.hostname === 'allow' || bw.hostname === 'leave')) {
      event.preventDefault();
      if (!isVibePage(wc.getURL())) return;
      if (bw.hostname === 'leave') return void loadInTab(tab, homeUrl());
      try {
        const target = new URL(bw.searchParams.get('u') || '');
        if (/^https?:$/.test(target.protocol)) {
          vibeAllowed.add(target.hostname);
          loadInTab(tab, target.href);
        }
      } catch {}
      return;
    }
    const ok = url.startsWith('http://') || url.startsWith('https://') || isHome(url);
    if (!ok) event.preventDefault();
  });

  let vibeRun = 0;
  wc.on('did-finish-load', () => {
    if (!getSettings().filters.aiSites) return;
    const url = wc.getURL();
    if (!/^https?:/i.test(url)) return;
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      return;
    }
    if (vibeAllowed.has(host) || isLocalHost(host)) return;
    const run = ++vibeRun;
    setTimeout(async () => {
      if (run !== vibeRun || wc.isDestroyed() || wc.getURL() !== url || !getSettings().filters.aiSites) return;
      try {
        const hits = vibe.cleanSignals(await wc.executeJavaScript(vibe.detectCode(LOW_END ? 500 : 1200), false));
        if (hits.length < vibe.THRESHOLD || run !== vibeRun || wc.isDestroyed() || wc.getURL() !== url) return;
        const q = new URLSearchParams({ u: url, theme: effectiveTheme() });
        for (const id of hits) q.append('l', vibe.LABELS[id]);
        wc.loadURL(`${VIBE_URL}?${q.toString()}`).catch(() => {});
      } catch {}
    }, 1800);
  });

  wc.on('will-attach-webview', event => event.preventDefault());

  wc.on('did-start-loading', () => {
    tab.loading = true;
    publish();
  });

  wc.on('did-stop-loading', () => {
    tab.loading = false;
    const currentUrl = logicalUrl(wc.getURL());
    tab.realUrl = currentUrl;
    tab.url = isHome(currentUrl) ? '' : currentUrl;
    tab.title = isHome(currentUrl) ? 'Nova aba' : (wc.getTitle() || tab.url || 'beleleuweb');
    if (isErrorPage(wc.getURL())) tab.title = 'Não foi possível abrir a página';
    if (isVibePage(wc.getURL())) tab.title = 'Alerta de site feito por IA';
    tab.lastActive = Date.now();
    publish();
    if (!tab.isPrivate) {
      addHistoryEntry({ url: currentUrl, title: tab.title });
      persistSession();
    }
  });

  wc.on('page-title-updated', (_event, title) => {
    if (!isHome(wc.getURL()) && !isErrorPage(wc.getURL()) && !isVibePage(wc.getURL())) {
      tab.title = title || tab.title;
      publish();
    }
  });

  wc.on('page-favicon-updated', (_event, favicons) => {
    if (Array.isArray(favicons) && favicons[0]) {
      tab.favicon = favicons[0];
      publish();
    }
  });

  wc.on('did-navigate', (_event, rawUrl) => {
    syncViewBackground(tab);
    const url = logicalUrl(rawUrl);
    tab.realUrl = url;
    tab.url = isHome(url) ? '' : url;
    tab.favicon = '';
    publish();
  });

  wc.on('did-navigate-in-page', (_event, rawUrl) => {
    const url = logicalUrl(rawUrl);
    tab.realUrl = url;
    tab.url = isHome(url) ? '' : url;
    publish();
    if (!tab.isPrivate && !isHome(url)) addHistoryEntry({ url, title: tab.title });
  });

  try {
    wc.setWebRTCIPHandlingPolicy('default_public_interface_only');
  } catch {}

  wc.on('did-fail-load', (_event, code, description, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3 || !/^https?:/i.test(validatedURL || '')) return;
    try {
      const failed = new URL(validatedURL);
      if (failed.protocol === 'https:' && upgradedHosts.has(failed.hostname) && [-101, -102, -118].includes(code) && win && !win.isDestroyed()) {
        const choice = dialog.showMessageBoxSync(win, {
          type: 'warning',
          buttons: ['Cancelar', 'Abrir sem criptografia'],
          defaultId: 0,
          cancelId: 0,
          title: 'Conexão não segura',
          message: `${failed.hostname} não oferece HTTPS.`,
          detail: 'Abrir sem criptografia expõe o que você enviar e receber a quem estiver na rede.',
          noLink: true
        });
        if (choice === 1) {
          httpAllowedHosts.add(failed.hostname);
          failed.protocol = 'http:';
          wc.loadURL(failed.href).catch(() => {});
          return;
        }
      }
    } catch {}
    const q = new URLSearchParams({
      u: validatedURL,
      d: description || String(code),
      theme: effectiveTheme()
    });
    tab.loading = false;
    wc.loadURL(`${ERROR_URL}?${q.toString()}`).catch(() => {});
  });

  wc.on('render-process-gone', () => {
    tab.loading = false;
    tab.crashed = true;
    tab.title = 'A página apresentou um erro';
    publish();
  });
}

function loadInTab(tab, address) {
  const target = resolveAddress(address, { homeUrl: homeUrl(), engine: getSettings().searchEngine });
  tab.loading = true;
  tab.lastActive = Date.now();
  publish();
  const p = tab.view.webContents.loadURL(target);
  if (p && typeof p.catch === 'function') {
    p.catch(() => {
      tab.loading = false;
      tab.title = 'Não foi possível abrir a página';
      publish();
    });
  }
}

function createTab(address = HOME_URL, { private: isPrivate = false, activate = true } = {}) {
  const tab = {
    id: `tab-${++nextId}`,
    title: 'Nova aba',
    url: '',
    realUrl: '',
    favicon: '',
    loading: false,
    suspended: false,
    isPrivate: Boolean(isPrivate),
    lastActive: Date.now(),
    view: null
  };
  tabs.push(tab);
  attachView(tab);
  if (activate) activeTabId = tab.id;
  layoutViews();
  loadInTab(tab, address || HOME_URL);
  publish();
  return tab.id;
}

function activateTab(id) {
  const tab = tabs.find(t => t.id === id);
  if (!tab) return;
  activeTabId = id;
  tab.lastActive = Date.now();
  viewsHidden = false;
  if (tab.suspended || !tab.view) {
    attachView(tab);
    loadInTab(tab, tab.realUrl || tab.url || HOME_URL);
  } else {
    if (tab.crashed) {
      tab.crashed = false;
      loadInTab(tab, tab.realUrl || tab.url || HOME_URL);
    }
    layoutViews();
    publish();
    tab.view.webContents.focus();
  }
}

function suspendTab(id) {
  const tab = tabs.find(t => t.id === id);
  if (!tab || tab.id === activeTabId || tab.suspended || !tab.view) return false;
  if (tab.isPrivate) return false;
  if (!tab.realUrl || isHome(tab.realUrl)) return false;

  const doSuspend = () => {
    try {
      tab.suspended = true;
      const v = tab.view;
      tab.view = null;
      win.contentView.removeChildView(v);
      v.webContents.close();
    } catch (error) {
      console.error('suspend', error.message);
    }
    publish();
  };

  let settled = false;
  const finish = dirty => {
    if (settled) return;
    settled = true;
    if (dirty) {
      tab.lastActive = Date.now() + 10 * 60000;
      publish();
    } else {
      doSuspend();
    }
  };
  const timer = setTimeout(() => finish(false), 500);
  tab.view.webContents
    .executeJavaScript(
      `(() => {
        try {
          const els = document.querySelectorAll('input,textarea,select');
          for (const el of els) {
            if (el.disabled) continue;
            const t = (el.type || '').toLowerCase();
            if (t === 'hidden' || t === 'submit' || t === 'button') continue;
            if (t === 'checkbox' || t === 'radio') { if (el.checked !== el.defaultChecked) return true; continue; }
            if (el.tagName === 'SELECT') { for (const o of el.options) { if (o.selected !== o.defaultSelected) return true; } continue; }
            const v = el.value == null ? '' : String(el.value);
            const d = el.defaultValue == null ? '' : String(el.defaultValue);
            if (v.length > 0 && v !== d) return true;
          }
          return false;
        } catch (e) { return false; }
      })()`,
      true
    )
    .then(dirty => {
      clearTimeout(timer);
      finish(Boolean(dirty));
    })
    .catch(() => {
      clearTimeout(timer);
      finish(false);
    });
  return true;
}

function closeTab(id) {
  const index = tabs.findIndex(t => t.id === id);
  if (index === -1) return;
  const [tab] = tabs.splice(index, 1);
  if (tab.realUrl && !isHome(tab.realUrl) && !tab.isPrivate) {
    closedStack.push({ url: tab.realUrl, title: tab.title });
    if (closedStack.length > 30) closedStack.shift();
  }
  try {
    if (tab.view) {
      win.contentView.removeChildView(tab.view);
      tab.view.webContents.close();
    }
  } catch {}

  if (activeTabId === id) {
    activeTabId = null;
    if (tabs.length) {
      const next = tabs[Math.min(index, tabs.length - 1)];
      activeTabId = next.id;
      if (next.suspended || !next.view) {
        attachView(next);
        loadInTab(next, next.realUrl || next.url || HOME_URL);
      }
    } else {
      createTab(homeUrl(), { private: tab.isPrivate });
      return;
    }
  }
  layoutViews();
  publish();
  persistSession();
}

function restoreClosedTab() {
  const entry = closedStack.pop();
  if (entry) createTab(entry.url, { activate: true });
  else publish();
}

function duplicateTab(id) {
  const tab = tabs.find(t => t.id === id);
  if (!tab) return;
  createTab(tab.realUrl || tab.url || homeUrl(), { private: tab.isPrivate, activate: true });
}

function moveTab(id, toIndex) {
  const from = tabs.findIndex(t => t.id === id);
  if (from === -1) return;
  const [tab] = tabs.splice(from, 1);
  tabs.splice(Math.max(0, Math.min(tabs.length, Number(toIndex))), 0, tab);
  publish();
}
function showTabMenu(id) {
  const tab = tabs.find(t => t.id === id);
  if (!tab) return;
  const template = [
    { label: 'Nova aba', click: () => createTab(homeUrl()) },
    { label: 'Duplicar aba', click: () => duplicateTab(id) },
    { type: 'separator' },
    { label: 'Recarregar', enabled: Boolean(tab.view), click: () => tab.view && tab.view.webContents.reload() },
    { label: 'Copiar endereço', enabled: Boolean(tab.realUrl && !isHome(tab.realUrl)), click: () => clipboard.writeText(tab.realUrl) },
    { type: 'separator' },
    {
      label: tab.suspended ? 'Carregar aba' : 'Suspender aba',
      enabled: !tab.isPrivate && tab.id !== activeTabId && Boolean(tab.realUrl) && !isHome(tab.realUrl),
      click: () => (tab.suspended ? activateTab(id) : suspendTab(id))
    },
    { type: 'separator' },
    { label: 'Fechar aba', click: () => closeTab(id) },
    {
      label: 'Fechar outras abas',
      enabled: tabs.length > 1,
      click: () => [...tabs].forEach(t => {
        if (t.id !== id) closeTab(t.id);
      })
    }
  ];
  Menu.buildFromTemplate(template).popup({ window: win });
}

function scanSuspension() {
  const s = getSettings();
  let minutes = Number(s.tabs.suspendAfterMinutes);
  if (!minutes || minutes <= 0) return;
  if (s.mode === 'lite' || LOW_END) minutes = Math.min(minutes, 3);
  if (s.mode === 'glass') return;
  const limit = minutes * 60000;
  const now = Date.now();
  const candidates = tabs
    .filter(t => t.id !== activeTabId && !t.suspended && t.view && !t.isPrivate && t.realUrl && !isHome(t.realUrl) && now - (t.lastActive || 0) > limit)
    .sort((a, b) => (a.lastActive || 0) - (b.lastActive || 0));
  for (const tab of candidates.slice(0, s.mode === 'lite' || LOW_END ? 4 : 2)) suspendTab(tab.id);
}

/* session */

function persistSession() {
  if (!getSettings().tabs.restoreSession) return;
  const lastTabs = tabs
    .filter(t => !t.isPrivate)
    .map(t => ({ url: t.realUrl || HOME_URL, title: t.title }));
  sessionStore.set('lastTabs', lastTabs.slice(0, 30));
  sessionStore.set('lastActive', Math.max(0, tabs.findIndex(t => t.id === activeTabId)));
}

function restoreSessionTabs() {
  if (!getSettings().tabs.restoreSession) return false;
  const last = Array.isArray(sessionStore.get('lastTabs')) ? sessionStore.get('lastTabs') : [];
  const valid = last.filter(t => t && typeof t.url === 'string' && (isWebUrl(t.url) || isHome(t.url)));
  if (!valid.length) return false;
  const activeIndex = Math.max(0, Math.min(valid.length - 1, Number(sessionStore.get('lastActive')) || 0));
  valid.forEach((t, i) => createTab(t.url || homeUrl(), { activate: i === activeIndex }));
  return true;
}

/* memory */

function memorySnapshot() {
  const metrics = app.getAppMetrics();
  const byPid = new Map();
  let total = 0;
  for (const m of metrics) {
    const mem = m.memory || {};
    const bytes = (mem.workingSetSize || mem.privateBytes || 0) * 1024;
    total += bytes;
    byPid.set(m.pid, { bytes, type: m.type });
  }
  const perTab = tabs.map(tab => {
    let bytes = 0;
    if (tab.view) {
      try {
        const pid = tab.view.webContents.getOSProcessId();
        const info = byPid.get(pid);
        if (info) bytes = info.bytes;
      } catch {}
    }
    return {
      id: tab.id,
      title: tab.title || 'Nova aba',
      url: displayUrl(tab.realUrl || tab.url),
      active: tab.id === activeTabId,
      suspended: Boolean(tab.suspended),
      isPrivate: Boolean(tab.isPrivate),
      memoryBytes: bytes
    };
  });
  return {
    totalBytes: total,
    processCount: metrics.length,
    tabCount: tabs.length,
    suspendedCount: tabs.filter(t => t.suspended).length,
    mode: getSettings().mode,
    perTab,
    capturedAt: Date.now()
  };
}

/* privacy */

async function clearBrowsingData(options = {}) {
  const ses = session.defaultSession;
  const jobs = [];
  if (options.cache) jobs.push(ses.clearCache());
  if (options.cookies) {
    jobs.push(
      ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] })
    );
  }
  if (options.history) historyStore.set('items', []);
  if (options.downloads) {
    downloads = [];
    downloadsStore.set('items', []);
    publishDownloads();
  }
  await Promise.allSettled(jobs);
  return true;
}

/* window */

function flushStores() {
  persistSession();
  for (const store of [settingsStore, historyStore, favoritesStore, downloadsStore, sessionStore]) store.flush();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 780,
    minHeight: 520,
    title: 'beleleuweb',
    icon: path.join(__dirname, '../../assets/icon.png'),
    backgroundColor: effectiveTheme() === 'dark' ? '#000000' : '#f5f5f3',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: effectiveTheme() === 'dark' ? '#000000' : '#efefec', symbolColor: effectiveTheme() === 'dark' ? '#e8e8e8' : '#1a1a1a', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  win.setMenuBarVisibility(false);
  applyWindowMaterial();
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  win.webContents.once('did-finish-load', () => {
    layoutViews();
    publish();
    // re-layout after renderer measures real toolbar height
    setTimeout(layoutViews, 80);
    setTimeout(layoutViews, 300);
  });
  for (const evt of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    win.on(evt, layoutViews);
  }
  win.on('focus', publish);
  win.on('close', flushStores);
  win.on('closed', () => {
    win = null;
  });
}

/* ipc */

function setupIpc() {
  ipcMain.handle('tab:new', (_e, url) => createTab(url || homeUrl(), { activate: true }));
  ipcMain.handle('tab:new-private', () => createTab(homeUrl(), { private: true, activate: true }));
  ipcMain.handle('tab:close', (_e, id) => closeTab(id));
  ipcMain.handle('tab:activate', (_e, id) => activateTab(id));
  ipcMain.handle('tab:duplicate', (_e, id) => duplicateTab(id));
  ipcMain.handle('tab:move', (_e, payload) => moveTab(payload && payload.id, payload && payload.toIndex));
  ipcMain.handle('tab:restore', () => restoreClosedTab());
  ipcMain.handle('tab:menu', (_e, id) => showTabMenu(id));
  ipcMain.handle('tab:suspend', (_e, id) => suspendTab(id));

  ipcMain.handle('nav:go', (_e, address) => {
    const tab = currentTab();
    if (!tab) return;
    if (tab.suspended || !tab.view) {
      activeTabId = tab.id;
      attachView(tab);
    }
    loadInTab(tab, address);
  });
  ipcMain.handle('nav:back', () => {
    const wc = currentTab() && currentTab().view ? currentTab().view.webContents : null;
    if (!wc) return;
    const nh = wc.navigationHistory;
    if (nh ? nh.canGoBack() : wc.canGoBack()) {
      if (nh) nh.goBack();
      else wc.goBack();
    }
  });
  ipcMain.handle('nav:forward', () => {
    const wc = currentTab() && currentTab().view ? currentTab().view.webContents : null;
    if (!wc) return;
    const nh = wc.navigationHistory;
    if (nh ? nh.canGoForward() : wc.canGoForward()) {
      if (nh) nh.goForward();
      else wc.goForward();
    }
  });
  ipcMain.handle('nav:reload', () => {
    const tab = currentTab();
    if (!tab) return;
    if (!tab.view) return activateTab(tab.id);
    if (tab.crashed || isErrorPage(tab.view.webContents.getURL())) {
      tab.crashed = false;
      return loadInTab(tab, tab.realUrl || HOME_URL);
    }
    tab.view.webContents.reload();
  });
  ipcMain.handle('nav:stop', () => {
    const tab = currentTab();
    if (tab && tab.view) tab.view.webContents.stop();
  });
  ipcMain.handle('nav:home', () => {
    const tab = currentTab();
    if (tab) loadInTab(tab, homeUrl());
  });

  ipcMain.handle('ui:toolbar-height', (_e, h) => setToolbarHeight(h));
  ipcMain.handle('ui:hide-views', (_e, hidden) => setViewsHidden(hidden));
  ipcMain.handle('ui:toggle-fullscreen', () => {
    if (win) win.setFullScreen(!win.isFullScreen());
  });

  ipcMain.handle('settings:get', () => publicSettings());
  ipcMain.handle('settings:set', (_e, patch) => setSettings(patch));
  ipcMain.handle('settings:reset', () => {
    settingsStore.data = normalize(DEFAULTS);
    settingsStore.saveSoon();
    applySettingsSideEffects();
    publish();
    return publicSettings();
  });

  ipcMain.handle('favorites:list', () => listFavorites());
  ipcMain.handle('favorites:add', (_e, payload) => {
    const items = listFavorites();
    const url = String((payload && payload.url) || '').trim();
    if (!url || !isWebUrl(url)) return items;
    const existing = items.find(i => i.url === url);
    if (existing) {
      existing.title = String((payload && payload.title) || existing.title || url).slice(0, 120);
    } else {
      items.unshift({
        id: `fav-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
        url,
        title: String((payload && payload.title) || url).slice(0, 120),
        createdAt: Date.now()
      });
    }
    saveFavorites(items);
    return items;
  });
  ipcMain.handle('favorites:update', (_e, payload) => {
    const items = listFavorites();
    const item = items.find(i => i.id === (payload && payload.id));
    if (item) {
      if (payload && typeof payload.title === 'string') item.title = payload.title.slice(0, 120);
      if (payload && typeof payload.url === 'string' && isWebUrl(payload.url)) item.url = payload.url;
      saveFavorites(items);
    }
    return items;
  });
  ipcMain.handle('favorites:remove', (_e, id) => {
    const items = listFavorites().filter(i => i.id !== id);
    saveFavorites(items);
    return items;
  });
  ipcMain.handle('favorites:move', (_e, payload) => {
    const items = listFavorites();
    const from = items.findIndex(i => i.id === (payload && payload.id));
    if (from === -1) return items;
    const [item] = items.splice(from, 1);
    const to = Math.max(0, Math.min(items.length, Number(payload && payload.toIndex) || 0));
    items.splice(to, 0, item);
    saveFavorites(items);
    return items;
  });

  ipcMain.handle('history:list', (_e, payload) => listHistory((payload && payload.query) || '', (payload && payload.limit) || 200));
  ipcMain.handle('history:remove', (_e, url) => {
    historyStore.set('items', (historyStore.get('items') || []).filter(i => i.url !== url));
    return listHistory('', 200);
  });
  ipcMain.handle('history:clear', () => {
    historyStore.set('items', []);
    return [];
  });

  const LANG_OK = new Set(['auto', 'pt', 'en', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh-CN', 'ru']);
  ipcMain.handle('translate:text', async (e, p) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) throw new Error('Origem não autorizada.');
    const text = String((p && p.text) || '').slice(0, 4500);
    const to = p && p.to;
    const from = (p && p.from) || 'auto';
    if (!text.trim() || !LANG_OK.has(to) || !LANG_OK.has(from) || to === 'auto') return { ok: false, error: 'Texto ou idioma inválido.' };
    try {
      const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=' + from + '&tl=' + to + '&q=' + encodeURIComponent(text);
      const res = await fetch(url, { signal: AbortSignal.timeout(10000), credentials: 'omit' });
      if (!res.ok) return { ok: false, error: res.status === 429 ? 'Muitas traduções seguidas. Tente de novo em alguns minutos.' : 'Serviço de tradução indisponível.' };
      const json = await res.json();
      const out = (json[0] || []).map(s => s[0]).join('');
      return { ok: true, text: out, detected: json[2] || '' };
    } catch {
      return { ok: false, error: 'Sem conexão com o serviço de tradução.' };
    }
  });
  ipcMain.handle('translate:page', (e, to) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents || !LANG_OK.has(to) || to === 'auto') return false;
    const tab = tabs.find(t => t.id === activeTabId);
    const u = tab && tab.view ? tab.view.webContents.getURL() : '';
    if (!/^https?:/i.test(u)) return false;
    createTab('https://translate.google.com/translate?sl=auto&tl=' + to + '&u=' + encodeURIComponent(u), { activate: true });
    return true;
  });

  const vault = new Vault();
  vault.filePath = path.join(app.getPath('userData'), 'vault.json');
  vault.onLock = () => send('vault:locked', true);
  let clipTimer = null;
  const fromUi = e => win && !win.isDestroyed() && e.sender === win.webContents;
  const guard = fn => (e, ...args) => {
    if (!fromUi(e)) throw new Error('Origem não autorizada.');
    try {
      return { ok: true, data: fn(...args) };
    } catch (error) {
      return { ok: false, error: error.message, status: vault.status() };
    }
  };
  ipcMain.handle('vault:status', guard(() => vault.status()));
  ipcMain.handle('vault:create', guard(master => { vault.create(master); return vault.list(); }));
  ipcMain.handle('vault:unlock', guard(master => { vault.unlock(master); return vault.list(); }));
  ipcMain.handle('vault:lock', guard(() => { vault.lock(); return true; }));
  ipcMain.handle('vault:list', guard(() => vault.list()));
  ipcMain.handle('vault:save', guard(entry => vault.upsert(entry)));
  ipcMain.handle('vault:remove', guard(id => vault.remove(id)));
  ipcMain.handle('vault:reveal', guard(id => vault.secret(id)));
  ipcMain.handle('vault:change-master', guard(p => { vault.changeMaster(p && p.a, p && p.b); return true; }));
  ipcMain.handle('vault:generate', guard(options => generatePassword(options)));
  ipcMain.handle('vault:copy', guard(p => {
    const { id, field } = p || {};
    const entry = vault.find(id);
    const value = field === 'username' ? entry.username : entry.password;
    clipboard.writeText(value);
    clearTimeout(clipTimer);
    clipTimer = setTimeout(() => {
      if (clipboard.readText() === value) clipboard.clear();
    }, 20000);
    return field === 'username' ? 'Usuário copiado.' : 'Senha copiada. A área de transferência será limpa em 20s.';
  }));
  app.on('before-quit', () => vault.lock());

  ipcMain.handle('downloads:list', () => downloads.slice(0, 100));
  ipcMain.handle('downloads:pause', (_e, id) => {
    const it = downloadItems.get(id);
    if (it && !it.isPaused()) it.pause();
  });
  ipcMain.handle('downloads:resume', (_e, id) => {
    const it = downloadItems.get(id);
    if (it && it.canResume()) it.resume();
  });
  ipcMain.handle('downloads:cancel', (_e, id) => {
    const it = downloadItems.get(id);
    if (it) it.cancel();
  });
  ipcMain.handle('downloads:open', (_e, id) => {
    const rec = downloads.find(d => d.id === id);
    if (rec && rec.savePath && fs.existsSync(rec.savePath)) shell.openPath(rec.savePath);
  });
  ipcMain.handle('downloads:show', (_e, id) => {
    const rec = downloads.find(d => d.id === id);
    if (rec && rec.savePath && fs.existsSync(rec.savePath)) shell.showItemInFolder(rec.savePath);
  });
  ipcMain.handle('downloads:clear', () => {
    downloads = downloads.filter(d => d.state === 'progressing');
    downloadsStore.set('items', downloads);
    publishDownloads();
    return downloads;
  });
  ipcMain.handle('downloads:remove', (_e, id) => {
    downloads = downloads.filter(d => d.id !== id);
    downloadsStore.set('items', downloads);
    publishDownloads();
    return downloads;
  });

  ipcMain.handle('privacy:clear', (_e, options) => clearBrowsingData(options || {}));
  ipcMain.handle('memory:stats', () => memorySnapshot());
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:open-external', (_e, url) => {
    if (isWebUrl(String(url || ''))) shell.openExternal(url);
  });
}

/* protocolo bw: fonte local e favicons dos atalhos da home */

protocol.registerSchemesAsPrivileged([
  { scheme: 'bw', privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);

const iconCache = new Map();

async function fetchBytes(url) {
  const res = await net.fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error('http ' + res.status);
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  return { buf: Buffer.from(await res.arrayBuffer()), type };
}

async function findIcon(host) {
  const tries = [];
  try {
    const html = (await fetchBytes('https://' + host + '/')).buf.toString('utf8', 0, 200000);
    const re = /<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/gi;
    let tag;
    while ((tag = re.exec(html))) {
      const href = /href=["']([^"']+)["']/i.exec(tag[0]);
      if (href) {
        try { tries.push(new URL(href[1], 'https://' + host + '/').href); } catch {}
      }
    }
  } catch {}
  tries.push('https://' + host + '/favicon.ico');
  for (const url of tries) {
    if (!/^https:\/\//.test(url)) continue;
    try {
      const got = await fetchBytes(url);
      if (got.buf.length > 0 && got.buf.length < 400000 && (got.type.startsWith('image/') || url.endsWith('.ico'))) {
        return { buf: got.buf, type: got.type.startsWith('image/') ? got.type : 'image/x-icon' };
      }
    } catch {}
  }
  return null;
}

function setupBwProtocol() {
  protocol.handle('bw', async request => {
    const u = new URL(request.url);
    if (u.hostname === 'font') {
      const file = path.join(__dirname, '..', '..', 'assets', 'Inter-Bold.woff2');
      return new Response(fs.readFileSync(file), { headers: { 'content-type': 'font/woff2' } });
    }
    if (u.hostname === 'icon') {
      const host = decodeURIComponent(u.pathname.slice(1)).toLowerCase();
      if (!/^[a-z0-9.-]+$/.test(host) || host.length > 253 || !host.includes('.') || /^[0-9.]+$/.test(host) || host.endsWith('.local')) return new Response('', { status: 400 });
      if (!iconCache.has(host)) iconCache.set(host, findIcon(host));
      const icon = await iconCache.get(host);
      if (!icon) return new Response('', { status: 404 });
      return new Response(icon.buf, { headers: { 'content-type': icon.type, 'cache-control': 'max-age=86400' } });
    }
    return new Response('', { status: 404 });
  });
}

/* boot */

/* PC com pouca memória: menos processos e rolagem simples */
const LITE_BUILD = Boolean(require('../../package.json').bwLite);
const LOW_END = LITE_BUILD || process.env.BW_LOW_END === '1' || require('node:os').totalmem() <= 4.5 * 1024 ** 3 || require('node:os').cpus().length <= 2;
if (LOW_END) {
  app.commandLine.appendSwitch('renderer-process-limit', '4');
  app.commandLine.appendSwitch('disable-smooth-scrolling');
  if (LITE_BUILD) {
    app.commandLine.appendSwitch('in-process-gpu');
    app.commandLine.appendSwitch('renderer-process-limit', '2');
    app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,HardwareMediaKeyHandling,MediaRouter,OptimizationHints,Translate');
  }
  app.commandLine.appendSwitch('js-flags', '--max-old-space-size=384');
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.beleleu.beleleuweb');
  setupBwProtocol();

  const base = app.getPath('userData');
  settingsStore.filePath = path.join(base, 'settings.json');
  historyStore.filePath = path.join(base, 'history.json');
  favoritesStore.filePath = path.join(base, 'favorites.json');
  downloadsStore.filePath = path.join(base, 'downloads.json');
  sessionStore.filePath = path.join(base, 'session.json');

  settingsStore.data = normalize(settingsStore.read());
  historyStore.data = { items: Array.isArray(historyStore.read().items) ? historyStore.read().items : [] };
  favoritesStore.data = { items: Array.isArray(favoritesStore.read().items) ? favoritesStore.read().items : [] };
  downloadsStore.data = { items: Array.isArray(downloadsStore.read().items) ? downloadsStore.read().items : [] };
  sessionStore.data = { lastTabs: [], lastActive: 0, ...sessionStore.read() };
  downloads = Array.isArray(downloadsStore.get('items')) ? downloadsStore.get('items') : [];
  downloads = downloads.map(d => (d.state === 'progressing' ? { ...d, state: 'interrupted', paused: false, finishedAt: d.finishedAt || Date.now() } : d));
  downloadsStore.set('items', downloads);

  if (LOW_END && !sessionStore.get('autoLiteDone')) {
    sessionStore.set('autoLiteDone', true);
    if (getSettings().mode === 'normal') {
      settingsStore.data = normalize({ ...getSettings(), mode: 'lite' });
      settingsStore.saveSoon();
    }
  }

  applySettingsSideEffects();
  setupIpc();
  createWindow();

  if (!restoreSessionTabs()) createTab(homeUrl(), { activate: true });
  suspendTimer = setInterval(scanSuspension, SUSPEND_SCAN_MS);

  nativeTheme.on('updated', () => {
    if (getSettings().theme === 'system') publish();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      if (!tabs.length) createTab(homeUrl(), { activate: true });
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', event => {
  clearInterval(suspendTimer);
  const wipe = getSettings().privacy.clearOnExit && !quitting;
  if (wipe) {
    quitting = true;
    event.preventDefault();
    historyStore.set('items', []);
    flushStores();
    Promise.allSettled([
      session.defaultSession.clearCache(),
      session.defaultSession.clearStorageData()
    ]).finally(() => app.quit());
  } else {
    flushStores();
  }
  try {
    session.fromPartition(PRIVATE_PARTITION).clearStorageData();
  } catch {}
});
