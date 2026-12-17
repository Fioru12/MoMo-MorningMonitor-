import { escapeHtml, showToast } from '../state.js';
import { loadWeather } from './widgets/weatherWidget.js';
import { loadSystem } from './widgets/systemWidget.js';
import { loadTodos } from './widgets/todosWidget.js';
import { loadNotes } from './widgets/notesWidget.js';
import { loadBookmarks } from './widgets/bookmarksWidget.js';
import { loadNews } from './widgets/newsWidget.js';

export function initCommandPalette() {
  const cmdPaletteOverlay = document.getElementById('cmdPaletteOverlay');
  const cmdPaletteInput = document.getElementById('cmdPaletteInput');
  if (!cmdPaletteOverlay) return;

  let data = null;
  let activeIdx = -1;

  async function loadData() {
    const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    const [todos, notes, bookmarks, snippets] = await Promise.all([get('/api/todos'), get('/api/notes'), get('/api/bookmarks'), get('/api/snippets')]);
    data = [
      ...todos.map((t) => ({ icon: t.done ? '☑️' : '✅', label: t.text, hint: 'Todo', run: () => goToWidget('todo') })),
      ...notes.map((n) => ({ icon: '📝', label: n.text, hint: 'Nota', run: () => goToWidget('notes') })),
      ...bookmarks.map((b) => ({ icon: '🔖', label: b.name, extra: b.url, hint: 'Apri', run: () => window.open(b.url, '_blank', 'noopener') })),
      ...snippets.map((sn) => ({ icon: '⌨️', label: sn.title, extra: sn.command, hint: 'Copia', run: () => copyText(sn.command) })),
      ...[...document.querySelectorAll('.grid-stack-item[gs-id]')].filter((el) => el.offsetParent !== null).map((el) => ({
        icon: '◧', label: el.querySelector('.widget-title, h2, h3')?.textContent.trim() || el.getAttribute('gs-id'), hint: 'Vai al widget',
        run: () => goToWidget(el.getAttribute('gs-id')),
      })),
    ];
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast('📋 Comando copiato');
    } catch {
      // Senza HTTPS (es. dal telefono via IP) la clipboard API non è disponibile.
      window.prompt('Copia il comando:', text);
    }
  }

  function goToWidget(id) {
    const el = document.querySelector(`.grid-stack-item[gs-id="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('palette-flash');
    setTimeout(() => el.classList.remove('palette-flash'), 1500);
  }

  function visibleItems() {
    return [...document.querySelectorAll('#cmdPaletteResults .cmd-palette-item')].filter((el) => el.style.display !== 'none');
  }

  function setActive(i) {
    const items = visibleItems();
    items.forEach((el) => el.classList.remove('active'));
    if (!items.length || i < 0) { activeIdx = -1; return; }
    activeIdx = (i + items.length) % items.length;
    items[activeIdx].classList.add('active');
    items[activeIdx].scrollIntoView({ block: 'nearest' });
  }

  function toggleCmdPalette(open) {
    if (open) {
      cmdPaletteOverlay.classList.add('visible');
      cmdPaletteOverlay.setAttribute('aria-hidden', 'false');
      cmdPaletteInput.value = '';
      cmdPaletteInput.focus();
      data = null;
      loadData().then(() => renderPalette(cmdPaletteInput.value));
      renderPalette('');
    } else {
      cmdPaletteOverlay.classList.remove('visible');
      cmdPaletteOverlay.setAttribute('aria-hidden', 'true');
    }
  }

  function renderPalette(q) {
    const results = document.getElementById('cmdPaletteResults');
    if (!results) return;
    const query = q.trim().toLowerCase();
    results.querySelectorAll('.cmd-palette-item[data-action]').forEach((el) => {
      el.style.display = !query || el.textContent.toLowerCase().includes(query) ? '' : 'none';
    });
    let dyn = document.getElementById('paletteDyn');
    if (!dyn) {
      dyn = document.createElement('div');
      dyn.id = 'paletteDyn';
      results.appendChild(dyn);
    }
    const matches = query && data
      ? data.filter((i) => (i.label + ' ' + (i.extra || '')).toLowerCase().includes(query)).slice(0, 12)
      : [];
    dyn.innerHTML = matches.map((i, n) => `<div class="cmd-palette-item palette-result" data-idx="${n}">${i.icon} <span class="palette-label">${escapeHtml(i.label.slice(0, 80))}</span>${i.extra ? ` <span class="palette-extra">${escapeHtml(i.extra.slice(0, 60))}</span>` : ''}<span class="palette-hint">${i.hint}</span></div>`).join('');
    dyn.querySelectorAll('.palette-result').forEach((el) => {
      el.addEventListener('click', () => { matches[+el.dataset.idx].run(); toggleCmdPalette(false); });
    });
    if (query && data && !matches.length && !visibleItems().length) {
      dyn.innerHTML = '<div class="palette-empty">Nessun risultato</div>';
    }
    setActive(query ? 0 : -1);
  }

  if (cmdPaletteInput) {
    let paletteDebounce;
    cmdPaletteInput.addEventListener('input', () => {
      clearTimeout(paletteDebounce);
      paletteDebounce = setTimeout(() => renderPalette(cmdPaletteInput.value), 120);
    });
    cmdPaletteInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(activeIdx + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(activeIdx <= 0 ? visibleItems().length - 1 : activeIdx - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (activeIdx >= 0) visibleItems()[activeIdx]?.click(); }
    });
  }

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggleCmdPalette(!cmdPaletteOverlay.classList.contains('visible'));
    } else if (e.key === 'Escape' && cmdPaletteOverlay.classList.contains('visible')) {
      toggleCmdPalette(false);
    }
  });

  cmdPaletteOverlay.addEventListener('click', (e) => {
    if (e.target === cmdPaletteOverlay) toggleCmdPalette(false);
  });

  document.querySelectorAll('.cmd-palette-item').forEach((item) => {
    item.addEventListener('click', () => {
      executeCmdAction(item.getAttribute('data-action'));
      toggleCmdPalette(false);
    });
  });
}

function executeCmdAction(action) {
  switch (action) {
    case 'theme':
      document.getElementById('themeToggle')?.click();
      break;
    case 'refresh':
      loadWeather();
      loadSystem();
      loadTodos();
      loadNotes();
      loadBookmarks();
      loadNews();
      break;
    case 'export-todos':
      window.open('/api/export/todos', '_blank');
      break;
    case 'export-notes':
      window.open('/api/export/notes', '_blank');
      break;
    case 'export-bookmarks':
      window.open('/api/export/bookmarks', '_blank');
      break;
    case 'export-system':
      window.open('/api/export/system', '_blank');
      break;
    case 'new-todo':
      document.getElementById('todoInput')?.focus();
      break;
    case 'new-note':
      document.getElementById('notesInput')?.focus();
      break;
    case 'grid':
      if (window.momoSetEditing) {
        const grid = document.getElementById('momoGrid');
        window.momoSetEditing(!grid.classList.contains('grid-editing'));
      }
      break;
    case 'reset-layout':
      localStorage.removeItem('momo-grid-layout-v10');
      location.reload();
      break;
    case 'focus':
      document.getElementById('focusInput')?.focus();
      break;
  }
}
