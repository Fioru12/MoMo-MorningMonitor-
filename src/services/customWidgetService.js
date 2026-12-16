// Widget personalizzati: il server scarica API JSON e feed RSS al posto del browser,
// così le chiavi API restano sul PC e non ci sono blocchi CORS.
const dns = require('node:dns').promises;
const net = require('node:net');
const dbService = require('../../data/db');
const { getCache, setCache } = require('./cacheService');

const SETTING_KEY = 'momo-custom-widgets';
const MAX_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;

function isPrivateIp(ip) {
  const clean = String(ip || '').trim().toLowerCase();
  if (!clean) return true;
  if (clean.startsWith('::ffff:')) return isPrivateIp(clean.slice(7));
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(clean)) return true;
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('URL non valido: deve iniziare con http:// o https://');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL non valido: deve iniziare con http:// o https://');
  }
  if (process.env.MOMO_ALLOW_PRIVATE_WIDGET_URLS === 'true') {
    return parsed.toString();
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Indirizzo locale o privato bloccato per sicurezza (protezione SSRF)');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Indirizzo locale o privato bloccato per sicurezza (protezione SSRF)');
    }
    return parsed.toString();
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error("Impossibile risolvere l'indirizzo del servizio");
  }
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('Indirizzo locale o privato bloccato per sicurezza (protezione SSRF)');
  }
  return parsed.toString();
}

async function readBodyWithLimit(res, maxBytes) {
  const contentLen = Number(res.headers.get('content-length') || 0);
  if (contentLen > maxBytes) {
    throw new Error('Risposta troppo grande (oltre 1 MB)');
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error('Risposta troppo grande (oltre 1 MB)');
    }
    return text;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('Risposta troppo grande (oltre 1 MB)');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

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
  let currentUrl = await assertSafePublicUrl(config.url);
  const reqHeaders = {
    'User-Agent': 'MoMo-MorningMonitor',
    ...(config.type === 'json' ? parseHeaders(config.headers) : {}),
  };

  let res;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    try {
      res = await fetch(currentUrl, {
        headers: reqHeaders,
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
    } catch (err) {
      throw new Error(err.name === 'TimeoutError' ? 'Il servizio non ha risposto entro 8 secondi' : "Impossibile raggiungere il servizio: controlla l'indirizzo");
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || hop === MAX_REDIRECTS) {
        throw new Error('Troppi redirect o destinazione redirect non valida');
      }
      currentUrl = await assertSafePublicUrl(new URL(location, currentUrl).toString());
      continue;
    }
    break;
  }

  if (!res.ok) throw new Error(`Il servizio ha risposto ${res.status}`);
  const text = await readBodyWithLimit(res, MAX_BYTES);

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

module.exports = { getCustomWidgetData, fetchSource, parseFeed, isPrivateIp, assertSafePublicUrl, SETTING_KEY };
