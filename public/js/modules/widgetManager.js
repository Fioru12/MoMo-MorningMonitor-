import { state, escapeHtml } from '../state.js';

const WIDGET_DEFS = [
  { id: 'weather', label: '🌤️ Meteo', desc: 'Temperatura & previsioni' },
  { id: 'system', label: '💻 Sistema', desc: 'CPU/RAM live' },
  { id: 'focus', label: '🎯 Focus', desc: 'Obiettivo del giorno' },
  { id: 'todo', label: '✅ Todo', desc: 'Task giornalieri' },
  { id: 'news', label: '📰 Briefing', desc: 'Notizie del mondo' },
  { id: 'notes', label: '📝 Note', desc: 'Note veloci' },
  { id: 'bookmarks', label: '🔖 Bookmarks', desc: 'Link rapidi' },
  { id: 'snippets', label: '📋 Snippets', desc: 'Comandi CLI' },
  { id: 'calendar', label: '📅 Calendario', desc: 'Mese corrente' },
  { id: 'network', label: '🌐 Rete', desc: 'IP & interfacce' },
  { id: 'storage', label: '💾 Storage', desc: 'Dischi' },
  { id: 'services', label: '⚙️ Servizi', desc: 'Systemctl' },
  { id: 'github', label: '🐙 GitHub', desc: 'Repo & profilo' },
  { id: 'crypto', label: '₿ Crypto', desc: 'BTC/ETH/SOL' },
  { id: 'markets', label: '📈 Borsa', desc: 'S&P 500, Nasdaq, FTSE MIB' },
  { id: 'etf', label: '📈 ETF', desc: 'QQQ, SPY, VWCE' },
  { id: 'timer', label: '⏱️ Pomodoro', desc: '25 min timer' },
];

// Widget personalizzati: aggiunti a runtime da customWidgets.js
let customDefs = [];
const allDefs = () => WIDGET_DEFS.concat(customDefs);
let rerender = () => {};

export function setCustomWidgetDefs(defs) {
  customDefs = defs;
  applyHidden();
  rerender();
}

const PROFILES = {
  morning: ['system', 'notes', 'bookmarks', 'snippets', 'network', 'storage', 'services', 'github', 'crypto', 'timer'],
  work: ['crypto', 'timer'],
  evening: ['services', 'network', 'storage', 'github'],
};

function getHidden() {
  try {
    return JSON.parse(localStorage.getItem('momo-hidden-widgets') || '[]');
  } catch {
    return [];
  }
}

function applyHidden() {
  const hidden = new Set(getHidden());
  allDefs().forEach((d) => {
    const el = document.querySelector(`.grid-stack-item[gs-id="${CSS.escape(d.id)}"]`);
    if (el) el.style.display = hidden.has(d.id) ? 'none' : '';
  });
  if (state.grid) {
    try {
      state.grid.compact();
    } catch {}
  }
}

export function initWidgetManager() {
  const overlay = document.getElementById('widgetManagerOverlay');
  const grid = document.getElementById('wmGrid');
  const btn = document.getElementById('widgetManagerBtn');
  const closeBtn = document.getElementById('wmClose');
  const doneBtn = document.getElementById('wmDone');
  const showAllBtn = document.getElementById('wmShowAll');

  function setHidden(arr) {
    localStorage.setItem('momo-hidden-widgets', JSON.stringify(arr));
    applyHidden();
  }

  function render() {
    if (!grid) return;
    const hidden = new Set(getHidden());
    grid.innerHTML = allDefs().map(
      (d) => `
      <label class="wm-item ${hidden.has(d.id) ? 'off' : ''}">
        <input type="checkbox" ${hidden.has(d.id) ? '' : 'checked'} data-id="${escapeHtml(d.id)}" />
        <span><div>${escapeHtml(d.label)}</div><div style="font-size:0.72rem;color:var(--text-tertiary);font-weight:500">${d.desc}</div></span>
      </label>
    `
    ).join('');
    grid.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('change', () => {
        const id = inp.getAttribute('data-id');
        let hiddenArr = getHidden();
        if (inp.checked) hiddenArr = hiddenArr.filter((x) => x !== id);
        else if (!hiddenArr.includes(id)) hiddenArr.push(id);
        setHidden(hiddenArr);
        render();
      });
    });
  }

  rerender = () => { if (overlay?.classList.contains('visible')) render(); };

  if (overlay && grid && btn) {
    const open = () => {
      render();
      overlay.classList.add('visible');
    };
    const close = () => overlay.classList.remove('visible');

    btn.addEventListener('click', open);
    if (closeBtn) closeBtn.addEventListener('click', close);
    if (doneBtn) doneBtn.addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    if (showAllBtn) {
      showAllBtn.addEventListener('click', () => {
        setHidden([]);
        render();
      });
    }
  }

  applyHidden();

  // Profili Mattina/Lavoro/Sera
  const profileBtns = document.querySelectorAll('.profile-btn');
  function applyProfile(name, keepHidden = false) {
    if (!keepHidden) localStorage.setItem('momo-hidden-widgets', JSON.stringify(PROFILES[name] || []));
    const hidden = getHidden();
    localStorage.setItem('momo-profile', name);
    profileBtns.forEach((b) => b.classList.toggle('active', b.dataset.profile === name));
    applyHidden();

    // Meteo occupa tutta la riga se Sistema è nascosto, altrimenti metà
    const weatherEl = document.querySelector('.grid-stack-item[gs-id="weather"]');
    if (weatherEl && state.grid) {
      try {
        state.grid.update(weatherEl, { w: hidden.includes('system') ? 12 : 6 });
      } catch {}
    }
  }
  profileBtns.forEach((b) => b.addEventListener('click', () => applyProfile(b.dataset.profile)));
  const savedProfile = localStorage.getItem('momo-profile');
  applyProfile(savedProfile && PROFILES[savedProfile] ? savedProfile : 'morning', localStorage.getItem('momo-hidden-widgets') !== null);

  // Il backup del gestore widget è lo stesso del footer (file completo, ripristino lato server).
  document.getElementById('wmImport')?.addEventListener('click', () => document.getElementById('importBackupInput')?.click());
}
