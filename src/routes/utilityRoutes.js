const express = require('express');
const router = express.Router();
const si = require('systeminformation');
const { getCache, setCache } = require('../services/cacheService');
const { formatBytes } = require('../utils/formatters');
const { getCalendarEvents } = require('../services/calendarService');
const { getCustomWidgetData, fetchSource } = require('../services/customWidgetService');

// --- Time ---
router.get('/time', (req, res) => {
  const timezones = [
    { label: 'Roma', zone: 'Europe/Rome' },
    { label: 'New York', zone: 'America/New_York' },
    { label: 'Londra', zone: 'Europe/London' },
    { label: 'Tokyo', zone: 'Asia/Tokyo' },
    { label: 'Sydney', zone: 'Australia/Sydney' },
    { label: 'Mosca', zone: 'Europe/Moscow' },
  ];

  const times = timezones.map((tz) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('it-IT', {
      timeZone: tz.zone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const dateStr = now.toLocaleDateString('it-IT', {
      timeZone: tz.zone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
    return { label: tz.label, time: timeStr, date: dateStr };
  });

  res.json(times);
});

// --- Storage ---
router.get('/storage', async (req, res) => {
  try {
    const cached = getCache('storage_data');
    if (cached) return res.json(cached);

    const fsSizes = await si.fsSize();
    const usage = (fsSizes || []).map((fs) => ({
      device: fs.fs || fs.mount,
      mount: fs.mount,
      type: fs.type,
      total: formatBytes(fs.size),
      used: formatBytes(fs.used),
      free: formatBytes(fs.available || fs.size - fs.used),
      percent: Math.round(fs.use || 0) + '%',
    }));

    const result = {
      disks: usage.map((u) => ({ device: u.device, size: u.total })),
      usage,
    };

    setCache('storage_data', result, 10000);
    res.json(result);
  } catch {
    res.json({ disks: [], usage: [] });
  }
});

// --- Network ---
router.get('/network', async (req, res) => {
  try {
    const cached = getCache('network_data');
    if (cached) return res.json(cached);

    const [ifaces, stats] = await Promise.all([si.networkInterfaces(), si.networkStats()]);

    const ifaceArray = Array.isArray(ifaces) ? ifaces : ifaces ? [ifaces] : [];
    const interfacesList = ifaceArray.map((iface) => ({
      name: iface.iface,
      ip: iface.ip4 || 'N/A',
      mac: iface.mac || 'N/A',
      state: iface.operstate || 'active',
    }));

    let totalRx = 0;
    let totalTx = 0;
    if (Array.isArray(stats)) {
      stats.forEach((s) => {
        totalRx += s.rx_bytes || 0;
        totalTx += s.tx_bytes || 0;
      });
    }

    const result = {
      interfaces: interfacesList,
      rxBytes: formatBytes(totalRx),
      txBytes: formatBytes(totalTx),
    };

    setCache('network_data', result, 5000);
    res.json(result);
  } catch {
    res.json({ interfaces: [], rxBytes: '0 B', txBytes: '0 B' });
  }
});

// --- Services ---
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

router.get('/services', async (req, res) => {
  try {
    const cached = getCache('services_status');
    if (cached) return res.json(cached);

    let serviceList;
    if (process.platform === 'win32') {
      const winServices = ['W3SVC', 'Spooler', 'Dhcp', 'Dnscache', 'EventLog', 'Themes', 'AudioSrv'];
      serviceList = await Promise.all(
        winServices.map(async (svc) => {
          try {
            const { stdout } = await execFileAsync('sc', ['query', svc], { encoding: 'utf8', timeout: 3000 });
            return { name: svc, status: stdout.includes('RUNNING') ? 'running' : 'stopped' };
          } catch {
            return { name: svc, status: 'not-found' };
          }
        })
      );
    } else {
      const defaultServices = ['nginx', 'apache2', 'mysql', 'postgresql', 'redis', 'docker', 'ssh', 'cron'];
      serviceList = await Promise.all(
        defaultServices.map(async (svc) => {
          try {
            const { stdout } = await execFileAsync('systemctl', ['is-active', svc], { encoding: 'utf8', timeout: 3000 });
            return { name: svc, status: stdout.trim() === 'active' ? 'running' : 'stopped' };
          } catch {
            return { name: svc, status: 'not-found' };
          }
        })
      );
    }
    setCache('services_status', serviceList, 15000);
    res.json(serviceList);
  } catch {
    res.json([]);
  }
});

// --- Docker ---
router.get('/docker', async (req, res) => {
  try {
    const cached = getCache('docker_containers');
    if (cached) return res.json(cached);

    const containers = await si.dockerContainers();
    const result = (containers || []).map((c) => ({
      id: c.id ? c.id.substring(0, 12) : '',
      name: c.name,
      image: c.image,
      state: c.state,
      status: c.status,
    }));

    setCache('docker_containers', result, 10000);
    res.json(result);
  } catch {
    res.json([]);
  }
});

// --- Calendar ---
router.get('/calendar', (req, res) => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();

  const days = [];
  for (let i = 1; i <= daysInMonth; i++) {
    days.push({
      day: i,
      month: month + 1,
      year,
      weekday: new Date(year, month, i).getDay(),
    });
  }

  res.json({
    month: month + 1,
    year,
    days,
    today: now.getDate(),
  });
});

// --- Calendar events (iCal) ---
router.get('/calendar/events', async (req, res) => {
  try {
    res.json(await getCalendarEvents());
  } catch (err) {
    res.json({ configured: true, events: [], error: "Impossibile leggere il calendario: controlla l'URL iCal" });
  }
});

// --- Widget personalizzati (API JSON / RSS) ---
router.get('/custom/:id', async (req, res) => {
  try {
    const data = await getCustomWidgetData(req.params.id);
    if (!data) return res.status(404).json({ error: 'Widget non trovato' });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// Anteprima nell'editor, prima di salvare: stessa logica, configurazione passata nel corpo.
router.post('/custom/preview', async (req, res) => {
  try {
    const { type, url, headers, limit } = req.body || {};
    if (!['json', 'rss'].includes(type)) return res.status(400).json({ error: 'Tipo non valido' });
    res.json(await fetchSource({ type, url, headers, limit }));
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// --- Timer ---
router.get('/timer', (req, res) => {
  res.json({ mode: 'pomodoro', duration: 25 * 60 });
});

// --- Snippet Exec / Web Terminal ---
const { exec } = require('child_process');
const crypto = require('crypto');

const TERMINAL_PIN = process.env.TERMINAL_PIN || crypto.randomInt(100000, 999999).toString();
if (!process.env.TERMINAL_PIN) {
  console.log(`🔒 PIN Web Terminal (non impostato in .env, generato per questa sessione): ${TERMINAL_PIN}`);
}

// Il terminale esegue comandi reali: di default è attivo solo se MoMo risponde al solo PC locale.
// Con HOST esposto in rete (es. Docker) va riattivato esplicitamente con TERMINAL_ENABLED=true.
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1'];
const TERMINAL_ENABLED = process.env.TERMINAL_ENABLED
  ? process.env.TERMINAL_ENABLED === 'true'
  : LOCAL_HOSTS.includes(process.env.HOST || '127.0.0.1');
if (!TERMINAL_ENABLED) {
  console.log('🔒 Web Terminal disattivato (MoMo è esposto in rete). Imposta TERMINAL_ENABLED=true per attivarlo.');
}

function pinMatches(candidate) {
  const a = Buffer.from(String(candidate || ''));
  const b = Buffer.from(TERMINAL_PIN);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Anti brute-force sul PIN: conta solo i tentativi falliti (i comandi riusciti non consumano il limite).
const execLimiter = require('express-rate-limit')({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: { error: 'Troppi tentativi con PIN errato, riprova tra 15 minuti' },
});

router.post('/snippets/exec', execLimiter, (req, res) => {
  if (!TERMINAL_ENABLED) {
    return res.status(403).json({ error: 'Web Terminal disattivato. Imposta TERMINAL_ENABLED=true per attivarlo.' });
  }
  const { command, pin } = req.body;

  if (!pinMatches(pin)) {
    return res.status(401).json({ error: 'PIN non valido o mancante' });
  }

  if (!command || typeof command !== 'string' || !command.trim()) {
    return res.status(400).json({ error: 'Comando non valido' });
  }

  const startTime = Date.now();
  const options = {
    timeout: 10000,
    maxBuffer: 1024 * 512, // 512 KB
    encoding: 'utf8',
  };

  exec(command.trim(), options, (error, stdout, stderr) => {
    const durationMs = Date.now() - startTime;
    res.json({
      ok: !error,
      command: command.trim(),
      stdout: stdout || '',
      stderr: stderr || (error ? error.message : ''),
      exitCode: error ? (error.code || 1) : 0,
      durationMs,
    });
  });
});

module.exports = router;

