import { state, escapeHtml, safeUrl, showToast, emptyState, timeAgo } from '../state.js';
import { setCustomWidgetDefs } from './widgetManager.js';

// Widget creati dall'utente: API JSON, feed RSS/Atom o pagina incorporata.
// La configurazione vive nel DB (impostazione "momo-custom-widgets"), non nel browser,
// perché può contenere chiavi API negli header.
const SETTING_KEY = 'momo-custom-widgets';
let configs = [];
const timers = new Map();
let editingId = null;

const TYPE_ICON = { json: '🔌', rss: '📡', embed: '🖼️' };

// "data.items[0].price" oppure "data.items.0.price"
export function getPath(obj, path) {
  if (!path) return obj;
  return String(path)
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)
    .reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function formatValue(v) {
  if (typeof v === 'number') return v.toLocaleString('it-IT', { maximumFractionDigits: Math.abs(v) < 1 ? 6 : 2 });
  if (typeof v === 'boolean') return v ? 'Sì' : 'No';
  if (v == null) return '—';
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 80);
  return String(v);
}

// Righe "Etichetta = percorso | unità"
export function parseFields(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [left, unit = ''] = line.split('|').map((x) => x.trim());
      const eq = left.indexOf('=');
      return eq > 0
        ? { label: left.slice(0, eq).trim(), path: left.slice(eq + 1).trim(), unit }
        : { label: '', path: left, unit };
    });
}

async function saveConfigs() {
  await fetch(`/api/settings/${SETTING_KEY}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: configs.length ? JSON.stringify(configs) : null }),
  });
  setCustomWidgetDefs(configs.map((c) => ({ id: `custom-${c.id}`, label: `${c.icon || TYPE_ICON[c.type]} ${c.title}`, desc: 'Personalizzato' })));
}

function widgetMarkup(c) {
  return `<div class="grid-stack-item-content widget widget-custom" data-custom-id="${escapeHtml(c.id)}">
    <div class="widget-header"><span class="widget-icon">${escapeHtml(c.icon || TYPE_ICON[c.type])}</span><h2>${escapeHtml(c.title)}</h2><span class="widget-timestamp custom-updated"></span><span class="drag-handle">⋮⋮</span><button class="widget-refresh custom-edit" aria-label="Modifica widget" title="Modifica">⚙</button><button class="widget-refresh custom-reload" aria-label="Aggiorna" title="Aggiorna">↻</button></div>
    <div class="widget-body custom-body"></div>
  </div>`;
}

function itemFor(c) {
  return document.querySelector(`.grid-stack-item[gs-id="custom-${CSS.escape(c.id)}"]`);
}

function mount(c) {
  const grid = state.grid;
  let item = itemFor(c);
  if (!item && grid) {
    // Nuovo widget: GridStack trova da solo il primo spazio libero.
    item = grid.addWidget({ id: `custom-${c.id}`, w: 4, h: 4, content: '' });
  }
  if (!item) return;
  // Un layout salvato può aver già creato un contenitore vuoto con questo id: lo riempiamo.
  item.innerHTML = widgetMarkup(c);
  item.querySelector('.custom-edit').addEventListener('click', () => openEditor(c.id));
  item.querySelector('.custom-reload').addEventListener('click', () => load(c, true));
  load(c);
  clearInterval(timers.get(c.id));
  if (c.type !== 'embed') {
    const ms = Math.max(1, Number(c.refresh) || 15) * 60 * 1000;
    timers.set(c.id, setInterval(() => { if (!document.hidden) load(c); }, ms));
  }
}

function unmount(id) {
  clearInterval(timers.get(id));
  timers.delete(id);
  const item = document.querySelector(`.grid-stack-item[gs-id="custom-${CSS.escape(id)}"]`);
  if (item && state.grid) state.grid.removeWidget(item);
}

function render(c, body, payload) {
  if (c.type === 'rss') {
    body.innerHTML = `<ul class="custom-list">${payload.items.map((it) => `
      <li><a href="${safeUrl(it.url)}" target="_blank" rel="noopener">${escapeHtml(it.title)}</a>${it.time ? `<span class="custom-sub">${timeAgo(new Date(it.time * 1000))}</span>` : ''}</li>`).join('')}</ul>`;
    return;
  }
  const data = payload.data;
  if (c.display === 'list') {
    const list = getPath(data, c.listPath);
    if (!Array.isArray(list)) throw new Error(`"${c.listPath || '(radice)'}" non è una lista`);
    body.innerHTML = list.length ? `<ul class="custom-list">${list.slice(0, Number(c.limit) || 10).map((it) => {
      const title = escapeHtml(formatValue(getPath(it, c.itemTitle)));
      const sub = c.itemSubtitle ? `<span class="custom-sub">${escapeHtml(formatValue(getPath(it, c.itemSubtitle)))}</span>` : '';
      const link = c.itemLink ? getPath(it, c.itemLink) : '';
      return `<li>${link ? `<a href="${safeUrl(link)}" target="_blank" rel="noopener">${title}</a>` : `<span>${title}</span>`}${sub}</li>`;
    }).join('')}</ul>` : emptyState('📭', 'Lista vuota');
    return;
  }
  const fields = parseFields(c.fields);
  if (!fields.length) {
    body.innerHTML = `<pre class="custom-raw">${escapeHtml(JSON.stringify(data, null, 2).slice(0, 2000))}</pre>`;
    return;
  }
  body.innerHTML = `<div class="custom-values ${fields.length === 1 ? 'single' : ''}">${fields.map((fd) => `
    <div class="custom-value"><div class="custom-value-num">${escapeHtml(formatValue(getPath(data, fd.path)))}${fd.unit ? `<span class="custom-unit">${escapeHtml(fd.unit)}</span>` : ''}</div>${fd.label ? `<div class="custom-value-label">${escapeHtml(fd.label)}</div>` : ''}</div>`).join('')}</div>`;
}

async function load(c, force = false) {
  const item = itemFor(c);
  const body = item?.querySelector('.custom-body');
  if (!body) return;
  if (c.type === 'embed') {
    body.innerHTML = /^https:\/\//i.test(c.url)
      ? `<iframe class="custom-embed" src="${safeUrl(c.url)}" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups allow-forms" title="${escapeHtml(c.title)}"></iframe>`
      : emptyState('⚠️', 'Le pagine incorporate richiedono un indirizzo https://');
    return;
  }
  try {
    if (force) item.querySelector('.custom-reload')?.classList.add('spinning');
    const res = await fetch(`/api/custom/${encodeURIComponent(c.id)}`);
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || `Errore ${res.status}`);
    render(c, body, payload);
    const ts = item.querySelector('.custom-updated');
    if (ts) ts.textContent = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    body.innerHTML = emptyState('⚠️', err.message);
  } finally {
    item.querySelector('.custom-reload')?.classList.remove('spinning');
  }
}

// ---------- Modelli pronti ----------
export const TEMPLATES = {
  meteo: { type: 'json', title: 'Meteo Roma', icon: '🌤️', display: 'values', refresh: 30,
    url: 'https://api.open-meteo.com/v1/forecast?latitude=41.9&longitude=12.5&current=temperature_2m,relative_humidity_2m,wind_speed_10m',
    fields: 'Temperatura = current.temperature_2m | °C\nUmidità = current.relative_humidity_2m | %\nVento = current.wind_speed_10m | km/h' },
  crypto: { type: 'json', title: 'Criptovalute', icon: '🪙', display: 'values', refresh: 10,
    url: 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=eur',
    fields: 'Bitcoin = bitcoin.eur | €\nEthereum = ethereum.eur | €\nSolana = solana.eur | €' },
  cambi: { type: 'json', title: 'Cambio valute', icon: '💱', display: 'values', refresh: 60,
    url: 'https://api.frankfurter.app/latest?from=EUR&to=USD,GBP,CHF,JPY',
    fields: '1€ in USD = rates.USD\n1€ in GBP = rates.GBP\n1€ in CHF = rates.CHF\n1€ in JPY = rates.JPY' },
  hn: { type: 'rss', title: 'Hacker News', icon: '🟧', url: 'https://hnrss.org/frontpage', limit: 8, refresh: 30 },
  ansa: { type: 'rss', title: 'ANSA', icon: '📰', url: 'https://www.ansa.it/sito/ansait_rss.xml', limit: 8, refresh: 30 },
  github: { type: 'json', title: 'Stato GitHub', icon: '🐙', display: 'values', refresh: 15,
    url: 'https://www.githubstatus.com/api/v2/status.json', fields: 'Stato = status.description' },
};

function applyTemplate() {
  const t = TEMPLATES[$('cwTemplate').value];
  if (!t) return;
  const map = { cwType: 'type', cwTitle: 'title', cwIcon: 'icon', cwUrl: 'url', cwDisplay: 'display', cwFields: 'fields', cwLimit: 'limit', cwRefresh: 'refresh' };
  for (const [field, key] of Object.entries(map)) if (t[key] !== undefined) $(field).value = t[key];
  for (const f of ['cwHeaders', 'cwListPath', 'cwItemTitle', 'cwItemSubtitle', 'cwItemLink']) $(f).value = '';
  $('cwPreview').hidden = true;
  syncEditorType();
}

// ---------- Editor ----------
const $ = (id) => document.getElementById(id);

function syncEditorType() {
  const type = $('cwType').value;
  const display = $('cwDisplay').value;
  document.querySelectorAll('[data-cw-for]').forEach((el) => {
    const want = el.dataset.cwFor.split(' ');
    el.hidden = !(want.includes(type) || (type === 'json' && want.includes(`json-${display}`)));
  });
  $('cwPreviewBtn').hidden = type === 'embed';
}

export function openEditor(id = null) {
  editingId = id;
  const c = configs.find((x) => x.id === id) || { type: 'json', display: 'values', refresh: 15, limit: 8 };
  $('cwTitleHeading').textContent = id ? 'Modifica widget' : 'Nuovo widget personalizzato';
  for (const [field, key] of [['cwType', 'type'], ['cwTitle', 'title'], ['cwIcon', 'icon'], ['cwUrl', 'url'], ['cwHeaders', 'headers'],
    ['cwDisplay', 'display'], ['cwFields', 'fields'], ['cwListPath', 'listPath'], ['cwItemTitle', 'itemTitle'],
    ['cwItemSubtitle', 'itemSubtitle'], ['cwItemLink', 'itemLink'], ['cwLimit', 'limit'], ['cwRefresh', 'refresh']]) {
    $(field).value = c[key] ?? '';
  }
  $('cwDelete').hidden = !id;
  $('cwTemplateRow').hidden = !!id;
  $('cwTemplate').value = '';
  $('cwPreview').hidden = true;
  syncEditorType();
  $('customWidgetOverlay').classList.add('visible');
  $('cwTitle').focus();
}

function closeEditor() {
  $('customWidgetOverlay').classList.remove('visible');
}

function readEditor() {
  return {
    id: editingId || Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: $('cwType').value,
    title: $('cwTitle').value.trim() || 'Widget',
    icon: $('cwIcon').value.trim(),
    url: $('cwUrl').value.trim(),
    headers: $('cwHeaders').value,
    display: $('cwDisplay').value,
    fields: $('cwFields').value,
    listPath: $('cwListPath').value.trim(),
    itemTitle: $('cwItemTitle').value.trim(),
    itemSubtitle: $('cwItemSubtitle').value.trim(),
    itemLink: $('cwItemLink').value.trim(),
    limit: Number($('cwLimit').value) || 8,
    refresh: Math.max(1, Number($('cwRefresh').value) || 15),
  };
}

async function preview() {
  const c = readEditor();
  const box = $('cwPreview');
  box.hidden = false;
  box.textContent = 'Caricamento…';
  try {
    const res = await fetch('/api/custom/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(c),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error);
    if (payload.type === 'rss') {
      box.textContent = `✅ ${payload.items.length} elementi trovati, es.: "${payload.items[0].title}"`;
      return;
    }
    // Mostra la struttura del JSON per aiutare a scrivere i percorsi.
    box.textContent = '✅ Risposta ricevuta. Struttura:\n' + JSON.stringify(payload.data, null, 2).slice(0, 3000);
  } catch (err) {
    box.textContent = '⚠️ ' + err.message;
  }
}

async function save(e) {
  e.preventDefault();
  const c = readEditor();
  if (!/^https?:\/\//i.test(c.url)) return showToast('Inserisci un URL che inizi con https://');
  const i = configs.findIndex((x) => x.id === c.id);
  if (i >= 0) configs[i] = c;
  else configs.push(c);
  await saveConfigs();
  closeEditor();
  mount(c);
  showToast(i >= 0 ? '✅ Widget aggiornato' : '✅ Widget aggiunto alla griglia');
}

async function remove() {
  if (!editingId || !confirm('Eliminare questo widget?')) return;
  configs = configs.filter((x) => x.id !== editingId);
  unmount(editingId);
  await saveConfigs();
  closeEditor();
  showToast('Widget eliminato');
}

export async function initCustomWidgets() {
  try {
    const settings = await fetch('/api/settings').then((r) => r.json());
    configs = JSON.parse(settings[SETTING_KEY] || '[]');
    if (!Array.isArray(configs)) configs = [];
  } catch {
    configs = [];
  }
  setCustomWidgetDefs(configs.map((c) => ({ id: `custom-${c.id}`, label: `${c.icon || TYPE_ICON[c.type]} ${c.title}`, desc: 'Personalizzato' })));
  configs.forEach(mount);

  $('cwType')?.addEventListener('change', syncEditorType);
  $('cwTemplate')?.addEventListener('change', applyTemplate);
  $('cwDisplay')?.addEventListener('change', syncEditorType);
  $('cwForm')?.addEventListener('submit', save);
  $('cwPreviewBtn')?.addEventListener('click', preview);
  $('cwDelete')?.addEventListener('click', remove);
  $('cwClose')?.addEventListener('click', closeEditor);
  $('customWidgetOverlay')?.addEventListener('click', (e) => { if (e.target.id === 'customWidgetOverlay') closeEditor(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('customWidgetOverlay')?.classList.contains('visible')) closeEditor(); });
  $('wmAddCustom')?.addEventListener('click', () => {
    document.getElementById('widgetManagerOverlay')?.classList.remove('visible');
    openEditor();
  });
}
