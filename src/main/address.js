'use strict';

const SEARCH_ENGINES = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  brave: { name: 'Brave', url: 'https://search.brave.com/search?q=' }
};

function isWebUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function looksLikeHost(value) {
  if (/\s/.test(value)) return false;
  if (/^localhost(:\d+)?(\/.*)?$/i.test(value)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(value)) return true;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/i.test(value);
}

function resolveAddress(rawValue, { homeUrl, engine = 'duckduckgo' } = {}) {
  const text = String(rawValue || '').trim();
  if (!text) return homeUrl;
  if (text === homeUrl || text === 'beleleu://home' || text === 'beleleu://newtab') return homeUrl;
  if (/^(about|chrome|edge|beleleu):/i.test(text)) return homeUrl;
  if (/^(file|javascript|data|vbscript):/i.test(text)) return homeUrl;
  if (isWebUrl(text)) return text;
  if (looksLikeHost(text)) return `https://${text}`;
  const base = (SEARCH_ENGINES[engine] || SEARCH_ENGINES.duckduckgo).url;
  return `${base}${encodeURIComponent(text)}`;
}

module.exports = { resolveAddress, isWebUrl, SEARCH_ENGINES };
