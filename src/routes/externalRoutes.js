const express = require('express');
const router = express.Router();
const { getWeatherData } = require('../services/weatherService');
const { getNewsData, getWorldNewsData } = require('../services/newsService');
const { getMarketsData } = require('../services/marketsService');
const { getGithubData } = require('../services/githubService');
const { getCache, setCache } = require('../services/cacheService');
const dbService = require('../../data/db');
const { getCalendarEvents, eventsOnDay } = require('../services/calendarService');

const { getQuoteOfTheDay } = require('../services/quoteService');

// --- Weather ---
router.get('/weather', async (req, res) => {
  try {
    const result = await getWeatherData(req.query.city || '');
    res.json(result);
  } catch (err) {
    res.json({ error: 'Impossibile recuperare il meteo' });
  }
});

// --- News ---
router.get('/news', async (req, res) => {
  try {
    const stories = await getNewsData();
    res.json(stories);
  } catch (err) {
    res.json([]);
  }
});

// --- World News ---
router.get('/worldnews', async (req, res) => {
  try {
    const items = await getWorldNewsData();
    res.json(items);
  } catch (err) {
    res.json([]);
  }
});

// --- Briefing ---
router.get('/briefing', async (req, res) => {
  try {
    const cached = getCache('briefing');
    if (cached) return res.json(cached);

    const [weatherRes, newsRes, todos, calRes] = await Promise.allSettled([
      getWeatherData().catch(() => null),
      getWorldNewsData().catch(() => []),
      dbService.getTodos().catch(() => []),
      getCalendarEvents(),
    ]);

    const weather = weatherRes.status === 'fulfilled' ? weatherRes.value : null;
    const news = newsRes.status === 'fulfilled' && Array.isArray(newsRes.value) ? newsRes.value.slice(0, 3) : [];
    const todosList = todos.status === 'fulfilled' ? todos.value : [];
    const quote = getQuoteOfTheDay();

    const todayEvents = calRes.status === 'fulfilled' ? eventsOnDay(calRes.value.events) : [];
    const pending = todosList.filter((t) => !t.done).length;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const open = todosList.filter((t) => !t.done);
    const overdue = open.filter((t) => t.dueDate && t.dueDate < today).length;
    const dueToday = open.filter((t) => t.dueDate === today).length;
    const escapeStr = (s) => String(s || '');
    const bullets = [
      weather && !weather.error ? `🌤️ ${escapeStr(weather.city)}: ${weather.temp}°C, ${escapeStr(weather.desc)} — tramonto ${escapeStr(weather.sunset)}` : '🌤️ Meteo non disponibile',
      news.length ? `📰 Top: "${escapeStr(news[0].title.slice(0, 70))}" — ${escapeStr(news[0].source)}` : '📰 Nessuna news',
      pending
        ? `✅ ${dueToday || overdue ? `${dueToday} in scadenza oggi${overdue ? `, ${overdue} scaduti` : ''} — ` : `Hai ${pending} task aperti — `}focus su "${escapeStr(open[0]?.text.slice(0, 40) || 'inizia da uno piccolo')}"`
        : '✅ Tutto fatto! Aggiungi il focus del giorno',
    ];
    if (todayEvents.length) {
      const first = todayEvents[0];
      const when = first.allDay ? 'tutto il giorno' : new Date(first.start).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      const more = todayEvents.length > 1 ? ` (+${todayEvents.length - 1} altri)` : '';
      bullets.splice(1, 0, `📅 Oggi: ${when} ${escapeStr(first.title.slice(0, 50))}${more}`);
    }

    const result = {
      bullets,
      weather: weather ? { city: weather.city, temp: weather.temp, desc: weather.desc } : null,
      news: news.slice(0, 3),
      quote,
      pending,
      generatedAt: new Date().toISOString(),
    };
    setCache('briefing', result, 5 * 60 * 1000);
    res.json(result);
  } catch (e) {
    res.json({ bullets: ['☀️ Buongiorno! Inizia con il tuo Focus #1'], pending: 0, generatedAt: new Date().toISOString() });
  }
});

// --- Quote ---
router.get('/quote', (req, res) => {
  res.json(getQuoteOfTheDay());
});

// --- Markets ---
router.get('/markets', async (req, res) => {
  try {
    const markets = await getMarketsData(req.query.type || '');
    res.json(markets);
  } catch (err) {
    res.json([]);
  }
});

// --- GitHub ---
router.get('/github', async (req, res) => {
  try {
    const data = await getGithubData(req.query.username || 'Fioru12');
    res.json(data);
  } catch {
    res.json({ user: null, repos: [] });
  }
});

module.exports = router;
