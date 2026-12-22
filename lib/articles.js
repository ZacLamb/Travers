// Programmatic SEO articles for traversgroupma.com.
//
// A new local article is written with the Claude API and published automatically
// every Monday, Wednesday and Friday morning (Eastern), roughly every 2–3 days.
// Articles are stored on the Railway volume (DATA_DIR), so they survive redeploys.
//
// Env:
//   ANTHROPIC_API_KEY   Claude API key (nothing is generated until this is set)
//   ARTICLE_MODEL       optional, defaults to claude-sonnet-5-5
//   ARTICLE_DAYS        optional, weekdays to publish (0=Sun..6=Sat), default "1,3,5"
//   ARTICLE_HOUR        optional, earliest Eastern hour to publish, default 9
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./stats');

const FILE = path.join(DATA_DIR, 'articles.json');
const MODEL = process.env.ARTICLE_MODEL || 'claude-sonnet-5-5';
const DAYS = (process.env.ARTICLE_DAYS || '1,3,5').split(',').map(Number);
const HOUR = Number(process.env.ARTICLE_HOUR || 9);
// A placeholder value (anything that isn't a real sk-ant- key) leaves auto-publishing off.
const hasKey = () => /^sk-ant-/.test((process.env.ANTHROPIC_API_KEY || '').trim());

let articles = [];
try { articles = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* none yet */ }

function save() {
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(articles, null, 1));
  fs.renameSync(FILE + '.tmp', FILE);
}

const list = () => [...articles].sort((a, b) => (a.date < b.date ? 1 : -1));
const find = (slug) => articles.find((a) => a.slug === slug);

const slugify = (s) => String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
const easternParts = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), hour: Number(p.hour), date: `${p.year}-${p.month}-${p.day}` };
};

// Topic ideas: real questions homeowners on the Cape and South Shore search for,
// paired with a service and a town so each article supports a money page.
const ANGLES = {
  'tree-service': [
    'signs a tree needs to come down before the next storm', 'tree removal vs. tree trimming: how to decide',
    'what to do when a storm drops a tree on your property', 'stump grinding vs. stump removal',
    'the best time of year for tree work', 'how to spot a dangerous or dying tree', 'clearing trees for a new build or addition',
    'pine trees near the house: when they become a risk',
  ],
  'patios-walkways': [
    'pavers vs. natural stone for a patio', 'how to plan a patio that fits your yard', 'walkway ideas that hold up to New England winters',
    'what makes a paver patio last', 'adding a fire pit area to your patio', 'patio drainage and why it matters',
  ],
  'retaining-walls': [
    'when a sloped yard needs a retaining wall', 'retaining wall materials compared', 'why retaining walls fail and how to avoid it',
    'terracing a hillside yard', 'retaining walls for coastal and sandy soil',
  ],
  'firewood-delivery': [
    'seasoned vs. green firewood', 'how much firewood you need for a winter', 'how to store firewood so it stays dry',
    'best hardwoods for a fireplace or wood stove',
  ],
};

function nextTopic(services, towns) {
  // Every angle gets used once before any angle repeats (then with a different town).
  const used = new Set(articles.map((a) => `${a.service}|${a.angle}|${a.town}`));
  const count = (key) => articles.reduce((n, a) => n + (key(a) ? 1 : 0), 0);
  const pool = [];
  for (const s of services) {
    for (const angle of ANGLES[s.slug] || []) {
      for (const town of towns) if (!used.has(`${s.slug}|${angle}|${town.slug}`)) pool.push({ service: s, angle, town });
    }
  }
  if (!pool.length) return null;
  const score = (t) => [
    count((a) => a.angle === t.angle),
    count((a) => a.service === t.service.slug),
    count((a) => a.town === t.town.slug),
  ];
  pool.sort((a, b) => {
    const x = score(a); const y = score(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  return pool[0];
}

async function callClaude(prompt) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': (process.env.ANTHROPIC_API_KEY || '').trim(),
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model: MODEL, max_tokens: 4000, messages: [{ role: 'user', content: prompt }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Claude API ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return (data.content || []).map((c) => c.text || '').join('');
}

async function generate({ biz, services, towns }) {
  const topic = nextTopic(services, towns);
  if (!topic) { console.log('articles: topic list used up'); return null; }
  const { service, angle, town } = topic;
  const prompt = `You write helpful local SEO articles for ${biz.name}, a family-owned landscape construction company in ${biz.city}, MA (${biz.years} years in business) serving ${biz.region} (${biz.coverage}). Services: tree service, patios & walkways, retaining walls, firewood delivery.

Write one article for homeowners about: "${angle}". Tie it naturally to ${town.name}, MA and the surrounding area, and to the service "${service.name}".

Rules:
- Practical, accurate, plain English. 900–1300 words. Write for a homeowner, not for search engines.
- Do NOT state prices, dollar amounts, statistics, laws or permit rules as facts unless they are general and safe; say "check with your town" where rules vary.
- Do NOT invent reviews, customers, awards, certifications, jobs or facts about ${biz.name}. You may mention it is family-owned, local for ${biz.years} years and offers free estimates.
- No phone numbers, no email addresses, no URLs in the text.
- Use simple HTML only inside paragraph and list strings: <strong> and <em>. No other tags.

Return ONLY valid JSON, no code fences, in this shape:
{"title":"article headline, under 70 characters","metaTitle":"SEO title under 62 characters ending with | Travers Group","meta":"meta description 140-158 characters","category":"short category, 1-3 words","summary":"one-sentence summary under 160 characters","sections":[{"h":"optional H2 (omit on the first section)","p":["paragraph", "..."],"list":["optional bullet", "..."]}]}`;

  const raw = await callClaude(prompt);
  const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  if (!json.title || !Array.isArray(json.sections) || !json.sections.length) throw new Error('article JSON missing fields');

  const clean = (s) => String(s || '').replace(/<(?!\/?(strong|em)>)[^>]*>/gi, '').replace(/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, '').trim();
  let slug = slugify(json.title);
  if (find(slug)) slug = `${slug}-${town.slug}`;
  const words = json.sections.reduce((n, s) => n + [...(s.p || []), ...(s.list || [])].join(' ').split(/\s+/).length, 0);
  const article = {
    slug,
    title: clean(json.title),
    metaTitle: clean(json.metaTitle || `${json.title} | Travers Group`),
    meta: clean(json.meta),
    category: clean(json.category || service.name),
    summary: clean(json.summary),
    date: easternParts().date,
    readMins: Math.max(3, Math.round(words / 230)),
    img: service.hero,
    service: service.slug,
    town: town.slug,
    angle,
    sections: json.sections.map((s) => ({
      h: s.h ? clean(s.h) : undefined,
      p: (s.p || []).map(clean).filter(Boolean),
      list: s.list && s.list.length ? s.list.map(clean).filter(Boolean) : undefined,
    })),
  };
  articles.push(article);
  save();
  console.log('articles: published', article.slug);
  return article;
}

let running = false;
async function tick(ctx) {
  if (running || !hasKey()) return;
  const now = easternParts();
  if (!DAYS.includes(now.day) || now.hour < HOUR) return;
  if (articles.some((a) => a.date === now.date)) return;
  running = true;
  try { await generate(ctx); } catch (e) { console.error('articles: generate failed', e.message); } finally { running = false; }
}

function start(ctx) {
  if (!hasKey()) console.log('articles: ANTHROPIC_API_KEY not set yet, auto-publishing is off');
  setTimeout(() => tick(ctx), 30 * 1000).unref();
  setInterval(() => tick(ctx), 30 * 60 * 1000).unref();
}

module.exports = { list, find, generate, start };
