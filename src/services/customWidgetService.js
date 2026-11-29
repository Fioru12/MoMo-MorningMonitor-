// Widget personalizzati: il server scarica API JSON e feed RSS al posto del browser,
// così le chiavi API restano sul PC e non ci sono blocchi CORS.
const dbService = require('../../data/db');
const { getCache, setCache } = require('./cacheService');

const SETTING_KEY = 'momo-custom-widgets';
const MAX_BYTES = 1024 * 1024;

async function getConfigs() {
  const settings = await dbService.getSettings();
  try {
    const list = JSON.parse(settings[SETTING_KEY] || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// "Authorization: Bearer xyz" (una per riga) → { Authorization: 'Bearer xyz' }
function parseHeaders(text) {
  const headers = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return headers;
}

function decode(str) {
  return String(str || '')
    .replace(/^\s*<!\[CDATA\[/, '')
    .replace(/\]\]>\s*$/, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
    .trim();
}

// RSS 2.0 (<item>) e Atom (<entry>, usato da YouTube, GitHub, Reddit).
function parseFeed(xml, limit = 10) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/g) || [];
  for (const block of blocks.slice(0, limit)) {
    const tag = (name) => (block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1] || '';
    const atomLink = (block.match(/<link[^>]*href="([^"]+)"/) || [])[1];
    const date = tag('pubDate') || tag('published') || tag('updated') || tag('dc:date');
    items.push({
      title: decode(tag('title')) || '(senza titolo)',
      url: decode(tag('link')) || atomLink || '',
      time: date ? Math.floor(new Date(decode(date)).getTime() / 1000) || null : null,
    });
  }
  return items;
}

async function fetchSource(config) {
  const url = String(config.url || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('URL non valido: deve iniziare con http:// o https://');

  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': 'MoMo-MorningMonitor', ...(config.type === 'json' ? parseHeaders(config.headers) : {}) },
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    throw new Error(err.name === 'TimeoutError' ? 'Il servizio non ha risposto entro 8 secondi' : "Impossibile raggiungere il servizio: controlla l'indirizzo");
  }
  if (!res.ok) throw new Error(`Il servizio ha risposto ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('Risposta troppo grande (oltre 1 MB)');

  if (config.type === 'rss') {
    const items = parseFeed(text, Math.min(Number(config.limit) || 8, 30));
    if (!items.length) throw new Error('Nessun elemento trovato: è davvero un feed RSS o Atom?');
    return { type: 'rss', items };
  }
  try {
    return { type: 'json', data: JSON.parse(text) };
  } catch {
    throw new Error('La risposta non è JSON valido');
  }
}

async function getCustomWidgetData(id) {
  const config = (await getConfigs()).find((c) => c.id === id);
  if (!config) return null;
  const cacheKey = `custom_${id}_${config.url}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;
  const data = await fetchSource(config);
  const minutes = Math.max(1, Number(config.refresh) || 15);
  setCache(cacheKey, data, minutes * 60 * 1000);
  return data;
}

module.exports = { getCustomWidgetData, fetchSource, parseFeed, SETTING_KEY };
