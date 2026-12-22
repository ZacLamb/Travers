// Lightweight first-party site stats for the weekly report.
// Counts human page views (by day and page) and website leads, stored as JSON on the
// Railway volume (DATA_DIR / RAILWAY_VOLUME_MOUNT_PATH), so they survive redeploys.
// No cookies, no IPs stored.
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, '..', '.data');
const FILE = path.join(DATA_DIR, 'stats.json');
const BOT = /bot|crawl|spider|slurp|preview|monitor|curl|wget|python|headless|lighthouse|facebookexternalhit|bingpreview/i;
const KEEP_DAYS = 120;

fs.mkdirSync(DATA_DIR, { recursive: true });

let stats = { days: {}, leads: [] };
try { stats = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* first run */ }
stats.days = stats.days || {};
stats.leads = stats.leads || [];

let dirty = false;
function save() {
  if (!dirty) return;
  dirty = false;
  const cutoff = dayKey(new Date(Date.now() - KEEP_DAYS * 864e5));
  for (const d of Object.keys(stats.days)) if (d < cutoff) delete stats.days[d];
  stats.leads = stats.leads.filter((l) => l.day >= cutoff);
  const tmp = FILE + '.tmp';
  fs.writeFile(tmp, JSON.stringify(stats), (err) => {
    if (err) return console.error('stats save failed', err.message);
    fs.rename(tmp, FILE, () => {});
  });
}
setInterval(save, 60 * 1000).unref();
process.on('SIGTERM', () => { try { fs.writeFileSync(FILE, JSON.stringify(stats)); } catch {} process.exit(0); });

function dayKey(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d); // YYYY-MM-DD
}

// Express middleware: count successful GET page views from real browsers.
function trackViews(req, res, next) {
  if (req.method !== 'GET' || req.path.startsWith('/api/') || /\.[a-z0-9]{2,5}$/i.test(req.path)) return next();
  const ua = req.get('user-agent') || '';
  if (!ua || BOT.test(ua)) return next();
  res.on('finish', () => {
    if (res.statusCode !== 200) return;
    const d = dayKey();
    const day = (stats.days[d] = stats.days[d] || { views: 0, pages: {}, refs: {} });
    day.views++;
    day.pages[req.path] = (day.pages[req.path] || 0) + 1;
    const ref = (req.get('referer') || '').replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
    if (ref && !ref.includes(req.hostname.replace(/^www\./, ''))) day.refs[ref] = (day.refs[ref] || 0) + 1;
    dirty = true;
  });
  next();
}

function recordLead(lead) {
  stats.leads.push({ day: dayKey(), service: lead.serviceName || lead.service || '', town: lead.town || '', urgent: !!lead.urgent });
  dirty = true;
  save();
}

// Summary for the last `days` days (ending yesterday, Eastern), plus the period before it.
function summary(days = 7) {
  const range = (offset) => {
    const keys = [];
    for (let i = offset + days; i > offset; i--) keys.push(dayKey(new Date(Date.now() - i * 864e5)));
    return keys;
  };
  const sum = (keys) => {
    const pages = {}; const refs = {}; let views = 0;
    for (const k of keys) {
      const d = stats.days[k]; if (!d) continue;
      views += d.views;
      for (const [p, n] of Object.entries(d.pages)) pages[p] = (pages[p] || 0) + n;
      for (const [r, n] of Object.entries(d.refs || {})) refs[r] = (refs[r] || 0) + n;
    }
    const leads = stats.leads.filter((l) => keys.includes(l.day));
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 8);
    return { from: keys[0], to: keys[keys.length - 1], views, leads: leads.length, leadList: leads, topPages: top(pages), topRefs: top(refs) };
  };
  return { current: sum(range(0)), previous: sum(range(days)) };
}

module.exports = { trackViews, recordLead, summary, DATA_DIR };
