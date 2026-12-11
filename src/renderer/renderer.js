'use strict';

/* beleleuweb — camada de interface.
   Todo estado de navegação vive no processo principal; aqui apenas
   desenhamos, medimos a barra e encaminhamos intenções. */

const api = window.beleleuweb;

const $ = sel => document.querySelector(sel);
const el = {
  toolbar: $('#toolbar'),
  tabs: $('#tabs'),
  tabstrip: $('#tabstrip'),
  newTab: $('#newTab'),
  back: $('#back'),
  homeBtn: $('#homeBtn'),
  btnGithub: $('#btnGithub'),
  forward: $('#forward'),
  reload: $('#reload'),
  addressForm: $('#addressForm'),
  address: $('#address'),
  security: $('#security'),
  securityIcon: $('#securityIcon'),
  favoriteToggle: $('#favoriteToggle'),
  btnHistory: $('#btnHistory'),
  btnDownloads: $('#btnDownloads'),
  btnMemory: $('#btnMemory'),
  btnSettings: $('#btnSettings'),
  btnPrivate: $('#btnPrivate'),
  btnMenu: $('#btnMenu'),
  downloadDot: $('#downloadDot'),
  scrim: $('#scrim'),
  panel: $('#panel'),
  panelTitle: $('#panelTitle'),
  panelActions: $('#panelActions'),
  panelBody: $('#panelBody'),
  panelClose: $('#panelClose'),
  menuPop: $('#menuPop'),
  settingsModal: $('#settingsModal'),
  settingsBody: $('#settingsBody'),
  settingsClose: $('#settingsClose'),
  toasts: $('#toasts')
};

let state = null;
let settings = null;
let favorites = [];
let downloads = [];
let openPanel = null;      // 'favorites' | 'history' | 'downloads' | 'memory'
let menuOpen = false;
let settingsOpen = false;
let addressDirty = false;
let pendingOptions = null; // configuração transitória do painel

/* ------------------------------------------------------------------ */
/* utilitários                                                        */
/* ------------------------------------------------------------------ */

function icon(id, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `icon ${cls}`.trim());
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${id}`);
  svg.appendChild(use);
  return svg;
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function prettyHost(url) {
  try {
    const u = new URL(url);
    return u.host.replace(/^www\./, '') + (u.pathname !== '/' ? u.pathname : '');
  } catch {
    return url || '';
  }
}

function hostOf(url) {
  try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; }
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function relativeDate(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

function dayLabel(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Hoje';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
}

let toastTimer = null;
function toast(message, iconId = 'i-check') {
  const node = document.createElement('div');
  node.className = 'toast';
  node.appendChild(icon(iconId));
  const span = document.createElement('span');
  span.textContent = message;
  node.appendChild(span);
  el.toasts.appendChild(node);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.style.opacity = '0';
    setTimeout(() => node.remove(), 200);
  }, 2400);
}

/* ------------------------------------------------------------------ */
/* tema / modo                                                        */
/* ------------------------------------------------------------------ */

function applyLook() {
  if (!settings) return;
  const theme = settings.effectiveTheme || 'light';
  document.body.classList.remove('theme-light', 'theme-dark');
  document.body.classList.add(`theme-${theme}`);
  document.body.classList.remove('mode-normal', 'mode-lite', 'mode-glass');
  document.body.classList.add(`mode-${settings.mode}`);
}

/* ------------------------------------------------------------------ */
/* barra: altura real → WebContentsView                                */
/* ------------------------------------------------------------------ */

let lastToolbarHeight = 0;
function syncToolbarHeight() {
  const h = Math.ceil(el.toolbar.getBoundingClientRect().height);
  document.documentElement.style.setProperty('--toolbar-h', `${h}px`);
  if (h !== lastToolbarHeight) {
    lastToolbarHeight = h;
    api.setToolbarHeight(h);
  }
}

new ResizeObserver(syncToolbarHeight).observe(el.toolbar);
window.addEventListener('resize', syncToolbarHeight);

/* ------------------------------------------------------------------ */
/* abas                                                               */
/* ------------------------------------------------------------------ */

let dragTabId = null;

function renderTabs() {
  el.tabs.innerHTML = '';
  if (!state) return;
  for (const tab of state.tabs) {
    const node = document.createElement('div');
    node.className = 'tab';
    node.dataset.id = tab.id;
    node.setAttribute('role', 'tab');
    node.title = tab.title || 'Nova aba';
    if (tab.active) node.classList.add('active');
    if (tab.isPrivate) node.classList.add('is-private');
    if (tab.suspended) node.classList.add('suspended');
    node.draggable = true;

    if (tab.loading) {
      const sp = document.createElement('span');
      sp.className = 'tab-spinner';
      node.appendChild(sp);
    } else if (tab.favicon && /^https?:|^data:/.test(tab.favicon)) {
      const img = document.createElement('img');
      img.className = 'tab-favicon';
      img.alt = '';
      img.src = tab.favicon;
      img.addEventListener('error', () => img.replaceWith(fallbackFavicon(tab)));
      node.appendChild(img);
    } else {
      node.appendChild(fallbackFavicon(tab));
    }

    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.title || 'Nova aba';
    node.appendChild(title);

    const close = document.createElement('button');
    close.className = 'tab-close';
    close.title = 'Fechar aba';
    close.setAttribute('aria-label', 'Fechar aba');
    close.appendChild(icon('i-close'));
    close.addEventListener('click', event => {
      event.stopPropagation();
      api.closeTab(tab.id);
    });
    node.appendChild(close);

    node.addEventListener('click', () => {
      if (!tab.active) api.activateTab(tab.id);
    });
    node.addEventListener('auxclick', event => {
      if (event.button === 1) { event.preventDefault(); api.closeTab(tab.id); }
    });
    node.addEventListener('contextmenu', event => {
      event.preventDefault();
      api.tabMenu(tab.id);
    });

    node.addEventListener('dragstart', event => {
      dragTabId = tab.id;
      node.classList.add('dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', tab.id);
    });
    node.addEventListener('dragend', () => {
      dragTabId = null;
      node.classList.remove('dragging');
      el.tabs.querySelectorAll('.drop-before').forEach(n => n.classList.remove('drop-before'));
    });
    node.addEventListener('dragover', event => {
      if (!dragTabId || dragTabId === tab.id) return;
      event.preventDefault();
      node.classList.add('drop-before');
    });
    node.addEventListener('dragleave', () => node.classList.remove('drop-before'));
    node.addEventListener('drop', event => {
      event.preventDefault();
      node.classList.remove('drop-before');
      if (!dragTabId || dragTabId === tab.id) return;
      const order = state.tabs.map(t => t.id);
      const targetIndex = order.indexOf(tab.id);
      api.moveTab(dragTabId, targetIndex);
      dragTabId = null;
    });

    el.tabs.appendChild(node);
  }
  syncToolbarHeight();
}

function fallbackFavicon(tab) {
  const span = document.createElement('span');
  span.className = 'tab-favicon placeholder';
  span.appendChild(icon(tab.isPrivate ? 'i-mask' : 'i-globe'));
  return span;
}

function renderChrome() {
  if (!state) return;
  el.back.disabled = !state.canGoBack;
  el.forward.disabled = !state.canGoForward;

  const reloadUse = el.reload.querySelector('use');
  if (reloadUse) reloadUse.setAttribute('href', state.loading ? '#i-stop' : '#i-reload');
  el.reload.title = state.loading ? 'Parar carregamento' : 'Recarregar (Ctrl+R)';

  if (!addressDirty) el.address.value = state.url || '';

  el.addressForm.classList.toggle('private-field', Boolean(state.isPrivate));
  el.security.classList.toggle('secure', Boolean(state.secure));
  el.security.classList.toggle('private', Boolean(state.isPrivate));
  el.securityIcon.querySelector('use').setAttribute('href',
    state.isPrivate ? '#i-mask' : state.secure ? '#i-lock' : '#i-globe');
  el.security.title = state.isPrivate
    ? 'Aba privada: nada fica salvo neste dispositivo'
    : state.secure ? 'Conexão segura (HTTPS)' : 'Conexão não criptografada';

  const currentFav = favorites.find(f => f.url === state.url);
  el.favoriteToggle.classList.toggle('on', Boolean(currentFav));
  el.favoriteToggle.title = currentFav ? 'Remover dos favoritos' : 'Adicionar aos favoritos';

  el.btnPrivate.classList.toggle('active', Boolean(state.isPrivate));
}

/* ------------------------------------------------------------------ */
/* endereço                                                           */
/* ------------------------------------------------------------------ */

el.address.addEventListener('focus', () => {
  el.address.select();
});
el.address.addEventListener('input', () => { addressDirty = true; });
el.address.addEventListener('blur', () => {
  addressDirty = false;
  if (state) el.address.value = state.url || '';
});
el.address.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    addressDirty = false;
    el.address.value = state ? (state.url || '') : '';
    el.address.blur();
  }
});

el.addressForm.addEventListener('submit', event => {
  event.preventDefault();
  const value = el.address.value.trim();
  if (!value) return;
  addressDirty = false;
  api.go(value);
  el.address.blur();
});

el.back.addEventListener('click', () => api.back());
el.homeBtn.addEventListener('click', () => api.home());
document.getElementById('brandBtn').addEventListener('click', () => api.home());
el.btnGithub.addEventListener('click', () => api.openExternal('https://github.com/beleleeu'));
el.forward.addEventListener('click', () => api.forward());
el.reload.addEventListener('click', () => (state && state.loading ? api.stop() : api.reload()));
el.newTab.addEventListener('click', () => api.newTab());
el.btnPrivate.addEventListener('click', () => api.newPrivateTab());

el.favoriteToggle.addEventListener('click', async () => {
  if (!state || !state.url) {
    toast('Esta página não pode ser favoritada');
    return;
  }
  const existing = favorites.find(f => f.url === state.url);
  if (existing) {
    favorites = await api.favorites.remove(existing.id);
    toast('Removido dos favoritos', 'i-star');
  } else {
    favorites = await api.favorites.add({ url: state.url, title: state.title || prettyHost(state.url) });
    toast('Adicionado aos favoritos', 'i-star');
  }
  renderChrome();
  if (openPanel === 'favorites') renderPanel();
});

/* ------------------------------------------------------------------ */
/* painéis                                                            */
/* ------------------------------------------------------------------ */

const PANEL_META = {
  favorites: { title: 'Favoritos' },
  history: { title: 'Histórico' },
  downloads: { title: 'Downloads' },
  memory: { title: 'Memória' }
};

async function openSidePanel(name, options) {
  pendingOptions = options || null;
  if (name === null) return closeSidePanel();
  openPanel = name;
  const meta = PANEL_META[name];
  el.panelTitle.textContent = meta.title;
  el.panel.hidden = false;
  el.panel.setAttribute('aria-hidden', 'false');
  el.scrim.hidden = false;
  hideViews(true);
  await renderPanel();
}

async function renderPanel() {
  el.panelActions.innerHTML = '';
  if (!openPanel) return;
  if (openPanel === 'favorites') await renderFavoritesPanel();
  else if (openPanel === 'history') await renderHistoryPanel();
  else if (openPanel === 'downloads') renderDownloadsPanel();
  else if (openPanel === 'memory') await renderMemoryPanel();
}

function closeSidePanel() {
  if (!openPanel) return;
  openPanel = null;
  pendingOptions = null;
  el.panel.hidden = true;
  el.panel.setAttribute('aria-hidden', 'true');
  el.scrim.hidden = true;
  if (!settingsOpen && !menuOpen) hideViews(false);
}

let viewsHidden = false;
function hideViews(hidden) {
  if (viewsHidden === hidden) return;
  viewsHidden = hidden;
  api.hideViews(hidden);
}

function addActionButton(label, iconId, onClick, variant = '') {
  const b = document.createElement('button');
  b.className = `btn ${variant}`.trim();
  if (iconId) b.appendChild(icon(iconId));
  const span = document.createElement('span');
  span.textContent = label;
  b.appendChild(span);
  b.addEventListener('click', onClick);
  el.panelActions.appendChild(b);
  return b;
}

function emptyState(text) {
  const div = document.createElement('div');
  div.className = 'empty';
  div.textContent = text;
  return div;
}

/* ----- favoritos ----- */

async function renderFavoritesPanel() {
  favorites = await api.favorites.list();

  if (state && state.url && !favorites.some(f => f.url === state.url)) {
    addActionButton('Favoritar esta página', 'i-star', async () => {
      favorites = await api.favorites.add({ url: state.url, title: state.title });
      toast('Adicionado aos favoritos', 'i-star');
      renderChrome();
      renderFavoritesPanel();
    }, 'solid');
    el.panelBody.innerHTML = '';
  } else {
    el.panelBody.innerHTML = '';
  }

  if (!favorites.length) {
    el.panelBody.appendChild(emptyState('Nenhum favorito ainda.\nUse a estrela na barra de endereço para guardar uma página.'));
    return;
  }

  const list = document.createElement('div');
  list.className = 'list';
  favorites.forEach((fav, index) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `
      <span class="row-icon">${escapeHtml((fav.title || hostOf(fav.url) || '?').trim().charAt(0).toUpperCase())}</span>
      <span class="row-main">
        <span class="row-title">${escapeHtml(fav.title || hostOf(fav.url) || fav.url)}</span>
        <span class="row-sub">${escapeHtml(hostOf(fav.url) || fav.url)}</span>
      </span>`;
    row.addEventListener('click', () => { api.go(fav.url); closeSidePanel(); });
    row.addEventListener('auxclick', e => { if (e.button === 1) api.newTab(fav.url); });

    const actions = document.createElement('span');
    actions.className = 'row-actions';

    const up = document.createElement('button');
    up.className = 'mini-btn';
    up.title = 'Mover para cima';
    up.appendChild(icon('i-arrow-up'));
    up.disabled = index === 0;
    up.addEventListener('click', async event => {
      event.stopPropagation();
      favorites = await api.favorites.move(fav.id, index - 1);
      renderFavoritesPanel();
    });

    const del = document.createElement('button');
    del.className = 'mini-btn danger';
    del.title = 'Remover';
    del.appendChild(icon('i-trash'));
    del.addEventListener('click', async event => {
      event.stopPropagation();
      favorites = await api.favorites.remove(fav.id);
      renderChrome();
      renderFavoritesPanel();
    });

    actions.append(up, del);
    row.appendChild(actions);
    list.appendChild(row);
  });
  el.panelBody.appendChild(list);
}

/* ----- histórico ----- */

let historyQuery = '';

async function renderHistoryPanel() {
  const items = await api.history.list({ query: historyQuery, limit: 300 });
  el.panelActions.innerHTML = '';
  addActionButton('Limpar histórico', 'i-trash', async () => {
    await api.history.clear();
    toast('Histórico apagado');
    renderHistoryPanel();
  }, 'danger');

  el.panelBody.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'search-box';
  box.appendChild(icon('i-history'));
  const input = document.createElement('input');
  input.type = 'search';
  input.placeholder = 'Buscar no histórico';
  input.value = historyQuery;
  let t = null;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      historyQuery = input.value;
      renderHistoryPanel();
    }, 140);
  });
  box.appendChild(input);
  el.panelBody.appendChild(box);

  if (!items.length) {
    el.panelBody.appendChild(emptyState(historyQuery ? 'Nada encontrado para esta busca.' : 'O histórico está vazio.'));
    return;
  }

  const list = document.createElement('div');
  list.className = 'list';
  let lastDay = '';

  for (const item of items) {
    const label = dayLabel(item.at);
    if (label !== lastDay) {
      lastDay = label;
      const head = document.createElement('div');
      head.className = 'day-head';
      head.textContent = label;
      list.appendChild(head);
    }
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `
      <span class="row-icon">${escapeHtml(hostOf(item.url).charAt(0).toUpperCase() || '?')}</span>
      <span class="row-main">
        <span class="row-title">${escapeHtml(item.title || item.url)}</span>
        <span class="row-sub">${escapeHtml(item.url)}</span>
      </span>`;
    const stamp = document.createElement('span');
    stamp.className = 'row-sub';
    stamp.style.flex = 'none';
    stamp.textContent = relativeDate(item.at);
    const actions = document.createElement('span');
    actions.className = 'row-actions';
    const del = document.createElement('button');
    del.className = 'mini-btn danger';
    del.title = 'Remover do histórico';
    del.appendChild(icon('i-trash'));
    del.addEventListener('click', async event => {
      event.stopPropagation();
      await api.history.remove(item.url);
      renderHistoryPanel();
    });
    actions.appendChild(del);
    row.append(stamp, actions);
    row.addEventListener('click', () => { api.go(item.url); closeSidePanel(); });
    row.addEventListener('auxclick', e => { if (e.button === 1) api.newTab(item.url); });
    list.appendChild(row);
  }
  el.panelBody.appendChild(list);
}

/* ----- downloads ----- */

function downloadStateLabel(d) {
  if (d.state === 'completed') return 'Concluído';
  if (d.state === 'cancelled') return 'Cancelado';
  if (d.state === 'interrupted') return 'Falhou';
  if (d.paused) return 'Pausado';
  return d.total ? `${Math.round((d.received / d.total) * 100)}%` : 'Baixando';
}

function renderDownloadsPanel() {
  el.panelActions.innerHTML = '';
  addActionButton('Limpar concluídos', 'i-trash', async () => {
    downloads = await api.downloadsApi.clear();
    renderDownloadsPanel();
  }, 'ghost');

  el.panelBody.innerHTML = '';
  if (!downloads.length) {
    el.panelBody.appendChild(emptyState('Nenhum download.'));
    return;
  }

  for (const d of downloads) {
    const node = document.createElement('div');
    node.className = 'dl';
    const pct = d.total ? Math.min(100, Math.round((d.received / d.total) * 100)) : d.state === 'completed' ? 100 : 0;
    node.innerHTML = `
      <div class="dl-top">
        <span class="dl-name" title="${escapeHtml(d.filename)}">${escapeHtml(d.filename)}</span>
        <span class="dl-state">${escapeHtml(downloadStateLabel(d))}</span>
      </div>
      <div class="dl-bar"><i style="width:${pct}%"></i></div>
      <div class="dl-actions"></div>`;
    const actions = node.querySelector('.dl-actions');

    const mkAction = (label, iconId, fn) => {
      const b = document.createElement('button');
      b.className = 'btn ghost';
      b.appendChild(icon(iconId));
      const s = document.createElement('span');
      s.textContent = label;
      b.appendChild(s);
      b.addEventListener('click', fn);
      actions.appendChild(b);
    };

    if (d.state === 'progressing') {
      mkAction(d.paused ? 'Retomar' : 'Pausar', 'i-download', () =>
        d.paused ? api.downloadsApi.resume(d.id) : api.downloadsApi.pause(d.id));
      mkAction('Cancelar', 'i-close', () => api.downloadsApi.cancel(d.id));
    } else if (d.state === 'completed') {
      mkAction('Abrir', 'i-open', () => api.downloadsApi.open(d.id));
      mkAction('Pasta', 'i-folder', () => api.downloadsApi.show(d.id));
      mkAction('Remover', 'i-trash', async () => {
        downloads = await api.downloadsApi.remove(d.id);
        renderDownloadsPanel();
      });
    } else {
      mkAction('Remover', 'i-trash', async () => {
        downloads = await api.downloadsApi.remove(d.id);
        renderDownloadsPanel();
      });
    }
    el.panelBody.appendChild(node);
  }
}

/* ----- memória ----- */

async function renderMemoryPanel() {
  const snap = await api.memoryStats();
  el.panelActions.innerHTML = '';
  addActionButton('Atualizar', 'i-pulse', renderMemoryPanel, 'ghost');

  el.panelBody.innerHTML = '';

  const grid = document.createElement('div');
  grid.className = 'stat-grid';
  const stats = [
    { val: formatBytes(snap.totalBytes), label: 'Memória total' },
    { val: String(snap.tabCount), label: 'Abas abertas' },
    { val: String(snap.suspendedCount), label: 'Suspensas' }
  ];
  for (const s of stats) {
    const card = document.createElement('div');
    card.className = 'stat';
    card.innerHTML = `<div class="stat-val">${escapeHtml(s.val)}</div><div class="stat-label">${escapeHtml(s.label)}</div>`;
    grid.appendChild(card);
  }
  el.panelBody.appendChild(grid);

  const memTabs = snap.perTab.filter(t => t.memoryBytes > 0);
  const totals = memTabs.reduce((sum, t) => sum + t.memoryBytes, 0) || 1;
  const track = document.createElement('div');
  track.className = 'mem-track';
  memTabs.forEach((t, i) => {
    const seg = document.createElement('span');
    seg.className = 'mem-seg';
    seg.style.width = `${(t.memoryBytes / totals) * 100}%`;
    seg.style.background = `hsl(${(i * 47) % 360} 34% ${state && state.mode === 'glass' ? 60 : 52}%)`;
    seg.title = `${t.title} — ${formatBytes(t.memoryBytes)}`;
    track.appendChild(seg);
  });
  el.panelBody.appendChild(track);

  const note = document.createElement('p');
  note.className = 'field-hint';
  note.style.padding = '0 10px 10px';
  note.textContent = `${snap.processCount} processos do navegador. Abas inativas são suspensas após o tempo definido em Configurações.`;
  el.panelBody.appendChild(note);

  if (!memTabs.length) {
    el.panelBody.appendChild(emptyState('Sem medições disponíveis.'));
    return;
  }

  const list = document.createElement('div');
  list.className = 'list';
  const sorted = [...snap.perTab].sort((a, b) => b.memoryBytes - a.memoryBytes);
  for (const tab of sorted) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `
      <span class="row-icon">${tab.isPrivate ? '·' : '↺'}</span>
      <span class="row-main">
        <span class="row-title">${escapeHtml(tab.title)}${tab.active ? ' · ativa' : ''}</span>
        <span class="row-sub">${escapeHtml(tab.suspended ? 'Suspensa' : (prettyHost(tab.url) || 'Página inicial'))}</span>
      </span>
      <span class="row-sub" style="flex:none">${escapeHtml(tab.suspended ? '—' : formatBytes(tab.memoryBytes))}</span>`;
    row.addEventListener('click', () => { api.activateTab(tab.id); closeSidePanel(); });
    list.appendChild(row);
  }
  el.panelBody.appendChild(list);
}

/* ------------------------------------------------------------------ */
/* menu                                                               */
/* ------------------------------------------------------------------ */

function toggleMenu(force) {
  menuOpen = typeof force === 'boolean' ? force : !menuOpen;
  el.menuPop.hidden = !menuOpen;
  el.btnMenu.classList.toggle('active', menuOpen);
  if (menuOpen) hideViews(true);
  else if (!openPanel && !settingsOpen) hideViews(false);
}

el.btnMenu.addEventListener('click', event => {
  event.stopPropagation();
  toggleMenu();
});

el.menuPop.addEventListener('click', event => {
  const item = event.target.closest('[data-menu]');
  if (!item) return;
  const action = item.dataset.menu;
  toggleMenu(false);
  switch (action) {
    case 'newTab': api.newTab(); break;
    case 'newPrivate': api.newPrivateTab(); break;
    case 'restore': api.restoreTab(); break;
    case 'favorites': openSidePanel('favorites'); break;
    case 'history': openSidePanel('history'); break;
    case 'downloads': openSidePanel('downloads'); break;
    case 'memory': openSidePanel('memory'); break;
    case 'home': api.home(); break;
    case 'fullscreen': api.toggleFullscreen(); break;
    case 'settings': openSettings(); break;
  }
});

document.addEventListener('click', event => {
  if (!menuOpen) return;
  if (el.menuPop.contains(event.target) || el.btnMenu.contains(event.target)) return;
  toggleMenu(false);
});

el.btnHistory.addEventListener('click', () => togglePanel('history'));
el.btnDownloads.addEventListener('click', () => togglePanel('downloads'));
el.btnMemory.addEventListener('click', () => togglePanel('memory'));
el.btnSettings.addEventListener('click', () => openSettings());
el.panelClose.addEventListener('click', closeSidePanel);

function togglePanel(name) {
  if (openPanel === name) closeSidePanel();
  else openSidePanel(name);
}

el.scrim.addEventListener('click', () => closeSidePanel());

/* ------------------------------------------------------------------ */
/* configurações                                                      */
/* ------------------------------------------------------------------ */

function switchRow(label, hint, checked, onChange) {
  const field = document.createElement('div');
  field.className = 'field';
  const text = document.createElement('div');
  text.innerHTML = `<div class="field-label">${escapeHtml(label)}</div>${hint ? `<div class="field-hint">${escapeHtml(hint)}</div>` : ''}`;
  const sw = document.createElement('label');
  sw.className = 'switch';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = Boolean(checked);
  input.addEventListener('change', () => onChange(input.checked));
  const knob = document.createElement('span');
  sw.append(input, knob);
  field.append(text, sw);
  return field;
}

function segmented(label, values, current, onChange, hint) {
  const field = document.createElement('div');
  field.className = 'field';
  const text = document.createElement('div');
  text.innerHTML = `<div class="field-label">${escapeHtml(label)}</div>${hint ? `<div class="field-hint">${escapeHtml(hint)}</div>` : ''}`;
  const seg = document.createElement('div');
  seg.className = 'seg';
  values.forEach(([value, name]) => {
    const b = document.createElement('button');
    b.textContent = name;
    if (value === current) b.classList.add('on');
    b.addEventListener('click', () => onChange(value));
    seg.appendChild(b);
  });
  field.append(text, seg);
  return field;
}

function groupBlock(title) {
  const g = document.createElement('div');
  g.className = 'group';
  if (title) {
    const h = document.createElement('p');
    h.className = 'group-title';
    h.textContent = title;
    g.appendChild(h);
  }
  return g;
}

async function patchSettings(patch) {
  settings = await api.setSettings(patch);
  applyLook();
}

function openSettings() {
  settingsOpen = true;
  el.settingsModal.hidden = false;
  hideViews(true);
  renderSettings();
}

function closeSettings() {
  settingsOpen = false;
  el.settingsModal.hidden = true;
  if (!openPanel && !menuOpen) hideViews(false);
}

el.settingsClose.addEventListener('click', closeSettings);
el.settingsModal.addEventListener('click', event => {
  if (event.target === el.settingsModal) closeSettings();
});

function renderSettings() {
  if (!settings) return;
  const root = el.settingsBody;
  root.innerHTML = '';
  root.focus({ preventScroll: true });

  const appearance = groupBlock('Aparência');
  appearance.appendChild(segmented(
    'Tema', [['light', 'Claro'], ['dark', 'Escuro'], ['system', 'Sistema']], settings.theme,
    value => patchSettings({ theme: value }).then(renderSettings)));
  appearance.appendChild(segmented(
    'Modo de desempenho',
    [['normal', 'Normal'], ['lite', 'Ultra Lite'], ['glass', 'Liquid Glass']],
    settings.mode,
    async value => {
      await patchSettings({ mode: value });
      renderSettings();
      if (settings && settings.mode === 'lite') toast('Ultra Lite: sem animações e desfoques', 'i-pulse');
      else if (settings && settings.mode === 'glass') toast('Liquid Glass ativado');
      else toast('Modo Normal ativado');
    },
    'Ultra Lite remove animações e desfoques; Liquid Glass usa superfícies translúcidas.'
  ));
  root.appendChild(appearance);

  const search = groupBlock('Pesquisa');
  const engineField = document.createElement('div');
  engineField.className = 'field';
  engineField.innerHTML = '<div class="field-label">Mecanismo de busca</div>';
  const select = document.createElement('select');
  Object.entries(settings.engines || {}).forEach(([key, info]) => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = info.name;
    if (key === settings.searchEngine) opt.selected = true;
    select.appendChild(opt);
  });
  select.addEventListener('change', () => patchSettings({ searchEngine: select.value }));
  engineField.appendChild(select);
  search.appendChild(engineField);
  root.appendChild(search);

  const home = groupBlock('Página inicial');
  home.appendChild(switchRow('Mostrar relógio', null, settings.home.showClock,
    value => patchSettings({ home: { ...settings.home, showClock: value } })));
  home.appendChild(switchRow('Mostrar atalhos', null, settings.home.showFavorites,
    value => patchSettings({ home: { ...settings.home, showFavorites: value } })));
  home.appendChild(switchRow('Mostrar acessos recentes', null, settings.home.showRecent,
    value => patchSettings({ home: { ...settings.home, showRecent: value } })));
  home.appendChild(segmented('Papel de parede',
    [['paper', 'Papel'], ['ink', 'Tinta'], ['dusk', 'Crepúsculo'], ['sand', 'Areia']],
    settings.home.wallpaper,
    value => patchSettings({ home: { ...settings.home, wallpaper: value } })));
  root.appendChild(home);

  const tabsGroup = groupBlock('Abas e memória');
  const suspendField = document.createElement('div');
  suspendField.className = 'field';
  suspendField.innerHTML = `
    <div>
      <div class="field-label">Suspender abas inativas após</div>
      <div class="field-hint">0 desativa a suspensão automática.</div>
    </div>`;
  const minutes = document.createElement('select');
  [0, 5, 10, 15, 30, 60].forEach(m => {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = m === 0 ? 'Nunca' : `${m} min`;
    if (settings.tabs.suspendAfterMinutes === m) opt.selected = true;
    minutes.appendChild(opt);
  });
  minutes.addEventListener('change', () =>
    patchSettings({ tabs: { ...settings.tabs, suspendAfterMinutes: Number(minutes.value) } }));
  suspendField.appendChild(minutes);
  tabsGroup.appendChild(suspendField);
  tabsGroup.appendChild(switchRow('Restaurar abas na próxima abertura', null, settings.tabs.restoreSession,
    value => patchSettings({ tabs: { ...settings.tabs, restoreSession: value } })));
  root.appendChild(tabsGroup);

  const privacyGroup = groupBlock('Privacidade');
  privacyGroup.appendChild(switchRow('Enviar cabeçalho Do Not Track', null, settings.privacy.doNotTrack,
    value => patchSettings({ privacy: { ...settings.privacy, doNotTrack: value } })));
  privacyGroup.appendChild(switchRow('Limpar dados ao sair', 'Histórico, cookies e cache.', settings.privacy.clearOnExit,
    value => patchSettings({ privacy: { ...settings.privacy, clearOnExit: value } })));

  const cleanRow = document.createElement('div');
  cleanRow.className = 'field';
  cleanRow.innerHTML = '<div><div class="field-label">Limpar dados agora</div><div class="field-hint">Afeta apenas a sessão normal.</div></div>';
  const cleanBtn = document.createElement('button');
  cleanBtn.className = 'btn danger';
  cleanBtn.textContent = 'Limpar';
  cleanBtn.addEventListener('click', async () => {
    cleanBtn.disabled = true;
    cleanBtn.textContent = 'Limpando…';
    await api.clearData({ cache: true, cookies: true, history: true });
    cleanBtn.disabled = false;
    cleanBtn.textContent = 'Limpar';
    toast('Dados de navegação apagados');
  });
  cleanRow.appendChild(cleanBtn);
  privacyGroup.appendChild(cleanRow);
  root.appendChild(privacyGroup);

  const downloadsGroup = groupBlock('Downloads');
  downloadsGroup.appendChild(switchRow('Perguntar onde salvar cada arquivo', null, settings.downloads.askWhereToSave,
    value => patchSettings({ downloads: { ...settings.downloads, askWhereToSave: value } })));
  root.appendChild(downloadsGroup);

  const about = groupBlock('Sobre');
  const aboutRow = document.createElement('div');
  aboutRow.className = 'field';
  aboutRow.innerHTML = '<div><div class="field-label">beleleuweb</div><div class="field-hint" id="appVersion">Carregando versão…</div></div>';
  const resetBtn = document.createElement('button');
  resetBtn.className = 'btn ghost';
  resetBtn.textContent = 'Restaurar padrões';
  resetBtn.addEventListener('click', async () => {
    settings = await api.resetSettings();
    applyLook();
    renderSettings();
    toast('Configurações restauradas');
  });
  aboutRow.appendChild(resetBtn);
  about.appendChild(aboutRow);
  root.appendChild(about);

  api.version().then(v => {
    const node = document.getElementById('appVersion');
    if (node) node.textContent = `Versão ${v} · Electron · DuckDuckGo por padrão`;
  });

  applyLook();
}

/* ------------------------------------------------------------------ */
/* atalhos                                                            */
/* ------------------------------------------------------------------ */

window.addEventListener('keydown', event => {
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (event.key === 'Escape') {
    if (settingsOpen) { closeSettings(); return; }
    if (menuOpen) { toggleMenu(false); return; }
    if (openPanel) { closeSidePanel(); return; }
  }

  if (ctrl && key === 't' && !event.shiftKey) { event.preventDefault(); api.newTab(); return; }
  if (ctrl && event.shiftKey && key === 't') { event.preventDefault(); api.restoreTab(); return; }
  if (ctrl && key === 'w') { event.preventDefault(); if (state && state.activeTabId) api.closeTab(state.activeTabId); return; }
  if (ctrl && key === 'l') { event.preventDefault(); el.address.focus(); return; }
  if (ctrl && key === 'r') { event.preventDefault(); api.reload(); return; }
  if (ctrl && key === 'h') { event.preventDefault(); togglePanel('history'); return; }
  if (ctrl && key === 'j') { event.preventDefault(); togglePanel('downloads'); return; }
  if (ctrl && event.shiftKey && key === 'n') { event.preventDefault(); api.newPrivateTab(); return; }
  if (ctrl && key === 'd') {
    event.preventDefault();
    el.favoriteToggle.click();
    return;
  }
  if (event.key === 'F11') { event.preventDefault(); api.toggleFullscreen(); return; }
  if (event.altKey && event.key === 'ArrowLeft') { event.preventDefault(); api.back(); return; }
  if (event.altKey && event.key === 'ArrowRight') { event.preventDefault(); api.forward(); return; }
});

/* ------------------------------------------------------------------ */
/* eventos do processo principal                                      */
/* ------------------------------------------------------------------ */

api.onState(next => {
  state = next;
  renderTabs();
  renderChrome();
  if (openPanel === 'downloads') renderDownloadsPanel();
});

api.onSettings(next => {
  settings = next;
  applyLook();
  if (settingsOpen) renderSettings();
});

api.onDownloads(list => {
  downloads = Array.isArray(list) ? list : [];
  const active = downloads.some(d => d.state === 'progressing');
  el.downloadDot.hidden = !active;
  if (openPanel === 'downloads') renderDownloadsPanel();
});

api.onDownloadStarted(info => {
  toast(`Baixando ${info.filename}`, 'i-download');
});

api.onDownloadDone(info => {
  if (info.state === 'completed') toast('Download concluído', 'i-check');
  else if (info.state === 'cancelled') toast('Download cancelado');
  else toast('Falha no download');
});



/* ------------------------------------------------------------------ */
/* inicialização                                                      */
/* ------------------------------------------------------------------ */

(async function boot() {
  settings = await api.getSettings();
  applyLook();
  favorites = await api.favorites.list();
  downloads = await api.downloadsApi.list();
  el.downloadDot.hidden = !downloads.some(d => d.state === 'progressing');
  syncToolbarHeight();
  setTimeout(syncToolbarHeight, 120);
})();

