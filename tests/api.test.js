/**
 * MoMo - API Tests (Self-contained)
 * Run: npm test
 */

const http = require('http');
const express = require('express');
const path = require('path');
const fs = require('fs');

// We test against our server endpoints
const PORT = 3999; // test port - isolato, non confligge con 3100
const BASE_URL = `http://localhost:${PORT}`;

// Helper per fare richieste HTTP
function request(path, options = {}) {
  return new Promise((resolve, reject) => {
    const reqOptions = {
      hostname: 'localhost',
      port: PORT,
      path: path,
      method: options.method || 'GET',
      headers: options.headers || {},
    };

    const req = http.request(reqOptions, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, data: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, headers: res.headers, data });
        }
      });
    });

    req.on('error', reject);
    if (options.body) {
      req.write(JSON.stringify(options.body));
    }
    req.end();
  });
}

async function runTests() {
  console.log('🧪 MoMo Self-Contained API Tests\n');
  let passed = 0;
  let failed = 0;

  // Start temporary server for testing
  process.env.PORT = PORT;
  process.env.TERMINAL_PIN = '000000'; // PIN fisso e noto, solo per i test
  process.env.MOMO_DB_PATH = path.join(require('os').tmpdir(), `momo-test-${process.pid}.sqlite`);
  // Clear require cache for server if needed or start it
  const serverModule = require('../server.js');

  // Wait 1 second for server to boot
  await new Promise(r => setTimeout(r, 1000));

  // Test 1: Health Check
  try {
    const res = await request('/api/health');
    if (res.status === 200 && res.data.status === 'ok') {
      console.log('✅ Health Check - Server is running');
      passed++;
    } else {
      throw new Error('Health check failed');
    }
  } catch (err) {
    console.log('❌ Health Check -', err.message);
    failed++;
  }

  // Test 2: System API
  try {
    const res = await request('/api/system');
    if (res.status === 200 && res.data.hostname && res.data.cpu) {
      console.log('✅ System API - Returns system info');
      passed++;
    } else {
      throw new Error('System API failed');
    }
  } catch (err) {
    console.log('❌ System API -', err.message);
    failed++;
  }

  // Test 3: Todos CRUD API
  try {
    // POST
    const postRes = await request('/api/todos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { text: 'Automated test todo' }
    });
    if (postRes.status === 201 && postRes.data.id) {
      const todoId = postRes.data.id;
      
      // GET
      const getRes = await request('/api/todos');
      const found = getRes.data.find(t => t.id === todoId);
      if (found) {
        // DELETE
        const delRes = await request(`/api/todos/${todoId}`, { method: 'DELETE' });
        if (delRes.status === 200) {
          console.log('✅ Todos API - CRUD operations passed');
          passed++;
        } else {
          throw new Error('Delete todo failed');
        }
      } else {
        throw new Error('Created todo not found in list');
      }
    } else {
      throw new Error('Create todo failed');
    }
  } catch (err) {
    console.log('❌ Todos API -', err.message);
    failed++;
  }

  // Test 4: Export CSV API (verifying SPA fallback fix)
  try {
    const res = await request('/api/export/system');
    if (res.status === 200 && res.headers['content-type'].includes('text/csv')) {
      console.log('✅ Export CSV API - Successfully returns CSV instead of SPA HTML');
      passed++;
    } else {
      throw new Error('Export CSV returned status ' + res.status);
    }
  } catch (err) {
    console.log('❌ Export CSV API -', err.message);
    failed++;
  }

  // Test 5: Snippet Exec API (Web Terminal)
  try {
    const res = await request('/api/snippets/exec', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { command: 'echo Hello MoMo', pin: '000000' },
    });
    if (res.status === 200 && res.data.ok && res.data.stdout.includes('Hello MoMo')) {
      console.log('✅ Snippet Exec API - Successfully executed CLI command in Web Terminal');
      passed++;
    } else {
      throw new Error('Snippet Exec returned status ' + res.status);
    }
  } catch (err) {
    console.log('❌ Snippet Exec API -', err.message);
    failed++;
  }

  // Test 6: Snippet Exec API rejects requests without a valid PIN
  try {
    const res = await request('/api/snippets/exec', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { command: 'echo Hello MoMo' },
    });
    if (res.status === 401) {
      console.log('✅ Snippet Exec API - Rejects requests without a valid PIN');
      passed++;
    } else {
      throw new Error('Expected 401, got ' + res.status);
    }
  } catch (err) {
    console.log('❌ Snippet Exec API (auth) -', err.message);
    failed++;
  }

  // Test 7: World News API
  try {
    const res = await request('/api/worldnews');
    const items = res.data;
    if (res.status === 200 && Array.isArray(items) && (items.length === 0 || (items[0].title && items[0].url && items[0].source))) {
      console.log('✅ World News API - Returns an array of articles with the expected shape');
      passed++;
    } else {
      throw new Error('World News API returned an unexpected shape, status ' + res.status);
    }
  } catch (err) {
    console.log('❌ World News API -', err.message);
    failed++;
  }

  // Test 8: Markets API
  try {
    const res = await request('/api/markets');
    const items = res.data;
    if (res.status === 200 && Array.isArray(items) && (items.length === 0 || (items[0].name && typeof items[0].price === 'number'))) {
      console.log('✅ Markets API - Returns an array of quotes with the expected shape');
      passed++;
    } else {
      throw new Error('Markets API returned an unexpected shape, status ' + res.status);
    }
  } catch (err) {
    console.log('❌ Markets API -', err.message);
    failed++;
  }

  // Test 9: Markets API type filter
  try {
    const res = await request('/api/markets?type=crypto');
    const items = res.data;
    const allCrypto = items.every(m => (m.type || '').toLowerCase() === 'crypto');
    if (res.status === 200 && Array.isArray(items) && allCrypto) {
      console.log('✅ Markets API - type filter returns only matching entries');
      passed++;
    } else {
      throw new Error('Markets API type filter returned non-matching entries');
    }
  } catch (err) {
    console.log('❌ Markets API (filter) -', err.message);
    failed++;
  }

  // Test 10: Settings API (salva, rilegge, rifiuta chiavi sconosciute, cancella)
  try {
    const before = (await request('/api/settings')).data['momo-theme'];
    const put = await request('/api/settings/momo-theme', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: { value: 'light' },
    });
    const got = await request('/api/settings');
    const bad = await request('/api/settings/evil-key', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: { value: 'x' },
    });
    await request('/api/settings/momo-theme', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: { value: null },
    });
    const after = await request('/api/settings');
    if (before !== undefined) {
      await request('/api/settings/momo-theme', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: { value: before },
      });
    }
    if (put.status === 200 && got.data['momo-theme'] === 'light' && bad.status === 400 && !('momo-theme' in after.data)) {
      console.log('✅ Settings API - Save, read, reject unknown keys, delete');
      passed++;
    } else {
      throw new Error('Unexpected settings behaviour');
    }
  } catch (err) {
    console.log('❌ Settings API -', err.message);
    failed++;
  }

  // Test 13: calendario iCal (evento di oggi + evento ricorrente settimanale) e riga nel briefing
  try {
    const pad = (n) => String(n).padStart(2, '0');
    const d = new Date();
    const ymd = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0',
      'BEGIN:VEVENT', 'UID:a@momo', `DTSTART:${ymd}T235000`, `DTEND:${ymd}T235500`, 'SUMMARY:Riunione test', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:b@momo', `DTSTART:${ymd}T000500`, 'RRULE:FREQ=WEEKLY', 'SUMMARY:Palestra', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const icsServer = http.createServer((req, res) => res.end(ics)).listen(3996);
    await request('/api/settings/momo-calendar-ics', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: { value: 'http://127.0.0.1:3996/cal.ics' },
    });
    const cal = (await request('/api/calendar/events')).data;
    const briefing = (await request('/api/briefing')).data;
    icsServer.close();
    await request('/api/settings/momo-calendar-ics', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: { value: null },
    });
    const gym = cal.events.filter((e) => e.title === 'Palestra').length;
    const hasMeeting = cal.events.some((e) => e.title === 'Riunione test');
    const inBriefing = briefing.bullets.some((b) => b.startsWith('📅 Oggi'));
    if (cal.configured && hasMeeting && gym >= 2 && inBriefing) {
      console.log('✅ Calendar API - Reads iCal, expands recurring events, adds today to briefing');
      passed++;
    } else {
      throw new Error(`meeting=${hasMeeting}, gym instances=${gym}, briefing=${inBriefing}`);
    }
  } catch (err) {
    console.log('❌ Calendar API -', err.message);
    failed++;
  }

  // Test 14: backup configurazione — esporta, modifica, reimporta e ritrova lo stato originale
  try {
    const json = { 'Content-Type': 'application/json' };
    await request('/api/todos', { method: 'POST', headers: json, body: { text: 'Todo da salvare' } });
    await request('/api/settings/momo-theme', { method: 'PUT', headers: json, body: { value: 'dark' } });
    const exp = await request('/api/backup/export');
    await request('/api/todos', { method: 'POST', headers: json, body: { text: 'Todo dopo il backup' } });
    await request('/api/settings/momo-theme', { method: 'PUT', headers: json, body: { value: 'light' } });
    const imp = await request('/api/backup/import', { method: 'POST', headers: json, body: exp.data });
    const bad = await request('/api/backup/import', { method: 'POST', headers: json, body: { hello: 1 } });
    const todos = (await request('/api/todos')).data.map((t) => t.text);
    const theme = (await request('/api/settings')).data['momo-theme'];
    const ok = exp.headers['content-disposition']?.includes('momo-backup-') && imp.status === 200 && bad.status === 400
      && todos.includes('Todo da salvare') && !todos.includes('Todo dopo il backup') && theme === 'dark';
    if (ok) {
      console.log('✅ Backup API - Export and import restore todos and settings');
      passed++;
    } else {
      throw new Error(`import=${imp.status}, bad=${bad.status}, todos=${todos}, theme=${theme}`);
    }
  } catch (err) {
    console.log('❌ Backup API -', err.message);
    failed++;
  }

  // Test 15: todo con scadenza e priorità — ordine, validazione e riga nel briefing
  try {
    const json = { 'Content-Type': 'application/json' };
    const pad = (n) => String(n).padStart(2, '0');
    const d = new Date();
    const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const existing = (await request('/api/todos')).data;
    for (const t of existing) await request(`/api/todos/${t.id}`, { method: 'DELETE' });
    await request('/api/todos', { method: 'POST', headers: json, body: { text: 'Normale' } });
    await request('/api/todos', { method: 'POST', headers: json, body: { text: 'Scade oggi', dueDate: today } });
    const urgent = await request('/api/todos', { method: 'POST', headers: json, body: { text: 'Urgente', priority: true } });
    const bad = await request('/api/todos', { method: 'POST', headers: json, body: { text: 'x', dueDate: 'domani' } });
    const order = (await request('/api/todos')).data.map((t) => t.text);
    await request(`/api/todos/${urgent.data.id}`, { method: 'PUT', headers: json, body: { priority: false, dueDate: '2000-01-01' } });
    const updated = (await request('/api/todos')).data.find((t) => t.id === urgent.data.id);
    await new Promise((r) => setTimeout(r, 10));
    require('../src/services/cacheService').setCache('briefing', null, 1);
    const briefing = (await request('/api/briefing')).data;
    const line = briefing.bullets.find((b) => b.startsWith('✅')) || '';
    const ok = urgent.data.priority === 1 && bad.status === 400
      && order.join('|') === 'Urgente|Scade oggi|Normale'
      && updated.priority === 0 && updated.dueDate === '2000-01-01'
      && line.includes('1 in scadenza oggi') && line.includes('1 scaduti');
    if (ok) {
      console.log('✅ Todo due dates & priority - Sorting, validation, briefing summary');
      passed++;
    } else {
      throw new Error(`order=${order}, bad=${bad.status}, updated=${JSON.stringify(updated)}, briefing="${line}"`);
    }
  } catch (err) {
    console.log('❌ Todo due dates & priority -', err.message);
    failed++;
  }

  // Test 16: API sconosciute → 404 JSON (non la pagina HTML), citazione del giorno locale
  try {
    const missing = await request('/api/non-esiste');
    const quote = (await request('/api/quote')).data;
    if (missing.status === 404 && missing.data.error && quote.content && quote.author) {
      console.log('✅ Unknown API 404 & local quote');
      passed++;
    } else {
      throw new Error('missing=' + missing.status + ', quote=' + JSON.stringify(quote));
    }
  } catch (err) {
    console.log('❌ Unknown API 404 & local quote -', err.message);
    failed++;
  }

  // Test 17: widget personalizzati — anteprima JSON e Atom, dati del widget salvato, errori chiari
  try {
    process.env.MOMO_ALLOW_PRIVATE_WIDGET_URLS = 'true';
    const json = { 'Content-Type': 'application/json' };
    const atom = '<feed><entry><title>Rilascio &amp; note</title><link href="https://example.com/r1"/><updated>2026-11-20T10:00:00Z</updated></entry></feed>';
    const mock = http.createServer((req, res) => {
      if (req.url === '/data.json') {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ auth: req.headers['x-api-key'] || null, data: { items: [{ price: 42.5 }] } }));
      }
      res.end(atom);
    }).listen(3995);
    const prevJson = await request('/api/custom/preview', { method: 'POST', headers: json, body: { type: 'json', url: 'http://127.0.0.1:3995/data.json', headers: 'X-Api-Key: segreta' } });
    const prevAtom = await request('/api/custom/preview', { method: 'POST', headers: json, body: { type: 'rss', url: 'http://127.0.0.1:3995/feed' } });
    const badUrl = await request('/api/custom/preview', { method: 'POST', headers: json, body: { type: 'json', url: 'file:///etc/passwd' } });
    await request('/api/settings/momo-custom-widgets', { method: 'PUT', headers: json, body: { value: JSON.stringify([{ id: 'w1', type: 'json', title: 'Test', url: 'http://127.0.0.1:3995/data.json' }]) } });
    const saved = await request('/api/custom/w1');
    const missing = await request('/api/custom/nope');
    mock.close();
    await request('/api/settings/momo-custom-widgets', { method: 'PUT', headers: json, body: { value: null } });
    const ok = prevJson.status === 200 && prevJson.data.data.auth === 'segreta'
      && prevAtom.data.items?.[0]?.title === 'Rilascio & note' && prevAtom.data.items[0].url === 'https://example.com/r1'
      && badUrl.status === 502 && /http/.test(badUrl.data.error)
      && saved.data.data?.data?.items?.[0]?.price === 42.5 && missing.status === 404;
    if (ok) {
      console.log('✅ Custom widgets - JSON with headers, Atom feed, saved widget data, errors');
      passed++;
    } else {
      throw new Error(JSON.stringify({ prevJson: prevJson.data, prevAtom: prevAtom.data, badUrl: badUrl.status, saved: saved.data, missing: missing.status }).slice(0, 400));
    }
  } catch (err) {
    console.log('❌ Custom widgets -', err.message);
    failed++;
  } finally {
    delete process.env.MOMO_ALLOW_PRIVATE_WIDGET_URLS;
  }

  // Test 18: protezione SSRF sui widget personalizzati (blocca localhost, LAN, cloud metadata e IPv6 loopback)
  try {
    const json = { 'Content-Type': 'application/json' };
    const targets = [
      'http://127.0.0.1:3995/secret',
      'http://localhost:3100/api/health',
      'http://192.168.1.1/admin',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]:3100/api/health',
    ];
    let allBlocked = true;
    for (const url of targets) {
      const r = await request('/api/custom/preview', { method: 'POST', headers: json, body: { type: 'json', url } });
      if (r.status !== 502 || !/SSRF/i.test(String(r.data?.error || ''))) {
        allBlocked = false;
        throw new Error(`SSRF target not blocked: ${url} -> status=${r.status} err=${r.data?.error}`);
      }
    }
    if (allBlocked) {
      console.log('✅ Custom widgets SSRF guard - Blocks loopback, LAN, metadata & IPv6 localhost');
      passed++;
    }
  } catch (err) {
    console.log('❌ Custom widgets SSRF guard -', err.message);
    failed++;
  }

  // Test 12: rate limit — uso normale mai bloccato, PIN errato bloccato dopo 10 tentativi
  try {
    let blockedNormal = 0;
    for (let i = 0; i < 450; i++) {
      const r = await request('/api/health');
      if (r.status === 429) blockedNormal++;
    }
    let last = 0;
    for (let i = 0; i < 12; i++) {
      const r = await request('/api/snippets/exec', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: { command: 'echo x', pin: '999999' },
      });
      last = r.status;
    }
    if (blockedNormal === 0 && last === 429) {
      console.log('✅ Rate limit - 450 normal requests allowed, wrong PIN locked out after 10 attempts');
      passed++;
    } else {
      throw new Error(`normal blocked=${blockedNormal}, last PIN status=${last}`);
    }
  } catch (err) {
    console.log('❌ Rate limit -', err.message);
    failed++;
  }

  // Test 11: backup giornaliero del database creato all'avvio
  try {
    const dir = path.join(path.dirname(process.env.MOMO_DB_PATH), 'backups');
    const today = new Date().toISOString().slice(0, 10);
    if (fs.existsSync(path.join(dir, `momo-${today}.sqlite`))) {
      console.log('✅ Backup - Daily database backup created');
      passed++;
    } else {
      throw new Error('Backup file not found in ' + dir);
    }
  } catch (err) {
    console.log('❌ Backup -', err.message);
    failed++;
  }

  console.log(`\n📊 Test Results: ${passed} passed, ${failed} failed.`);

  process.exit(failed > 0 ? 1 : 0);
}

runTests();
