const express = require('express');
const path = require('path');
const compression = require('compression');

const biz = require('./data/business');
const services = require('./data/services');
const towns = require('./data/towns');
const demoPages = require('./data/demolition');
const images = require('./data/images');
const { serviceTown, townHub, list } = require('./data/compose');
const { sendLead } = require('./lib/ghl');
const { afterHoursPhone } = require('./lib/afterHours');
const { trackViews, recordLead, summary } = require('./lib/stats');
const articles = require('./lib/articles');
const report = require('./lib/report');

const app = express();
const PORT = process.env.PORT || 3000;
const SITE_URL = (process.env.SITE_URL || 'https://www.traversgroupma.com').replace(/\/$/, '');

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');
app.use(compression());
app.set('trust proxy', 1);
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d' }));

// 6 PM–8 AM Eastern: show the after-hours phone number (see lib/afterHours.js).
app.use(afterHoursPhone);
app.use(trackViews);

// Canonical host: use www. GoDaddy forwards the apex domain to this host.
// Do not redirect www back to the apex: that would create a redirect loop.
app.use((req, res, next) => {
  if (req.hostname.toLowerCase() === 'traversgroupma.com') {
    return res.redirect(301, `https://www.traversgroupma.com${req.originalUrl}`);
  }
  next();
});

// ---------- Demolition lives on its own site: traversdemolition.com ----------
const DEMO_SITE = (process.env.DEMO_SITE_URL || 'https://www.traversdemolition.com').replace(/\/$/, '');
const DEMO_SERVICE_MAP = {
  'house-demolition': 'residential-demolition', 'interior-demolition': 'interior-demolition',
  'shed-removal': 'garage-shed-removal', 'garage-demolition': 'garage-shed-removal', 'deck-removal': 'garage-shed-removal',
  'light-commercial-demolition': 'commercial-demolition', 'debris-removal': 'debris-removal', 'site-preparation': 'excavation-site-prep',
};
const DEMO_TOWNS = ['plymouth-ma', 'marshfield-ma', 'duxbury-ma', 'hingham-ma', 'kingston-ma', 'pembroke-ma', 'hanover-ma', 'norwell-ma',
  'scituate-ma', 'carver-ma', 'plympton-ma', 'wareham-ma', 'bourne-ma', 'sandwich-ma'];
const demoSiteUrl = (slug) => (DEMO_SERVICE_MAP[slug] ? `${DEMO_SITE}/services/${DEMO_SERVICE_MAP[slug]}` : `${DEMO_SITE}/services`);
const demoTownUrl = (slug) => (DEMO_TOWNS.includes(slug) ? `${DEMO_SITE}/service-areas/${slug}` : `${DEMO_SITE}/service-areas`);
const isDemo = (s) => s && s.slug === 'demolition';

const svcUrl = (s) => (isDemo(s) ? `${DEMO_SITE}/` : `/services/${s.slug}`);
const townUrl = (t) => `/service-areas/${t.slug}`;
const stUrl = (s, t) => (isDemo(s) ? demoTownUrl(t.slug) : `/services/${s.slug}/${t.slug}`);
const demoUrl = (d) => demoSiteUrl(d.slug);
const absUrl = (u) => (/^https?:/.test(u) ? u : SITE_URL + u);
const artUrl = (a) => `/articles/${a.slug}`;

// 301 every old demolition URL on this site to the matching traversdemolition.com page.
app.get('/services/demolition', (req, res) => res.redirect(301, `${DEMO_SITE}/`));
app.get('/services/demolition/:slug', (req, res) => {
  const { slug } = req.params;
  if (DEMO_SERVICE_MAP[slug]) return res.redirect(301, demoSiteUrl(slug));
  if (/-ma$/.test(slug)) return res.redirect(301, demoTownUrl(slug));
  return res.redirect(301, `${DEMO_SITE}/services`);
});

app.locals = Object.assign(app.locals, {
  biz, services, towns, img: images.src, srcset: images.srcset, siteImg: images.site,
  svcUrl, townUrl, stUrl, demoUrl, demoPages, absUrl, artUrl, DEMO_SITE, articleList: () => articles.list(), list, SITE_URL, year: new Date().getFullYear(),
});

function render(res, view, data) {
  res.render(view, { canonical: SITE_URL + res.req.path.replace(/\/$/, ''), breadcrumbs: [], ...data });
}

// ---------- Pages ----------
app.get('/', (req, res) => render(res, 'home', {
  title: 'Travers Group | Tree Service, Patios, Retaining Walls & Demolition | Cape Cod & South Shore',
  description: `Family-owned landscape construction in Bourne, MA for ${biz.years} years. Tree removal, stump grinding, patios & walkways, retaining walls, demolition and firewood delivery from Eastham to Duxbury.`,
}));

app.get('/services', (req, res) => render(res, 'services', {
  title: 'Services | Tree Work, Hardscaping, Demolition & Firewood | Travers Group',
  description: 'Tree removal and stump grinding, patio and walkway installation, retaining walls, demolition and seasoned firewood delivery across Cape Cod and the South Shore.',
  breadcrumbs: [{ name: 'Services', url: '/services' }],
}));

app.get('/services/:slug', (req, res, next) => {
  const service = services.find((s) => s.slug === req.params.slug);
  if (!service) return next();
  render(res, 'service', {
    service, title: service.title, description: service.metaDescription, ogImage: service.hero,
    breadcrumbs: [{ name: 'Services', url: '/services' }, { name: service.name, url: svcUrl(service) }],
  });
});

app.get('/services/:slug/:town', (req, res, next) => {
  const service = services.find((s) => s.slug === req.params.slug);
  const town = towns.find((t) => t.slug === req.params.town);
  if (service && service.slug === 'demolition' && !town) {
    const page = demoPages.find((d) => d.slug === req.params.town);
    if (!page) return next();
    return render(res, 'demo-sub', {
      service, page, title: page.title, description: page.meta, ogImage: page.img,
      breadcrumbs: [
        { name: 'Services', url: '/services' },
        { name: service.name, url: svcUrl(service) },
        { name: page.name, url: demoUrl(page) },
      ],
    });
  }
  if (!service || !town) return next();
  const c = serviceTown(service, town, towns);
  render(res, 'service-town', {
    service, town, c, title: c.title, description: c.meta, ogImage: service.hero,
    breadcrumbs: [
      { name: 'Services', url: '/services' },
      { name: service.name, url: svcUrl(service) },
      { name: `${town.name}, MA`, url: stUrl(service, town) },
    ],
  });
});

app.get('/service-areas', (req, res) => render(res, 'areas', {
  title: 'Service Areas | Cape Cod & South Shore, Eastham to Duxbury | Travers Group',
  description: 'Travers Group serves 18 towns across Cape Cod and the South Shore — from Eastham to Duxbury — with tree service, patios, retaining walls, demolition and firewood delivery.',
  breadcrumbs: [{ name: 'Service Areas', url: '/service-areas' }],
}));

app.get('/service-areas/:town', (req, res, next) => {
  const town = towns.find((t) => t.slug === req.params.town);
  if (!town) return next();
  const c = townHub(town);
  render(res, 'town', {
    town, c, title: c.title, description: c.meta,
    nearby: town.nearby.map((s) => towns.find((t) => t.slug === s)).filter(Boolean),
    breadcrumbs: [{ name: 'Service Areas', url: '/service-areas' }, { name: `${town.name}, MA`, url: townUrl(town) }],
  });
});

app.get('/articles', (req, res) => render(res, 'articles', {
  articles: articles.list(),
  title: 'Homeowner Guides | Tree Work, Patios & Retaining Walls | Travers Group',
  description: 'Practical guides for Cape Cod and South Shore homeowners on tree care and removal, patios and walkways, retaining walls and firewood, from Travers Group in Bourne, MA.',
  breadcrumbs: [{ name: 'Articles', url: '/articles' }],
}));

app.get('/articles/:slug', (req, res, next) => {
  const article = articles.find(req.params.slug);
  if (!article) return next();
  const service = services.find((s) => s.slug === article.service);
  const town = towns.find((t) => t.slug === article.town);
  render(res, 'article', {
    article, service, town, articles: articles.list(), title: article.metaTitle, description: article.meta, ogImage: article.img, ogType: 'article',
    breadcrumbs: [{ name: 'Articles', url: '/articles' }, { name: article.title, url: artUrl(article) }],
  });
});

app.get('/about', (req, res) => render(res, 'about', {
  title: `About Travers Group | Family-Owned for ${biz.years} Years | Bourne, MA`,
  description: `For ${biz.years} years, Mike and the Travers family have built patios, retaining walls and outdoor spaces across Cape Cod and the South Shore. Meet the family-owned team in Bourne, MA.`,
  breadcrumbs: [{ name: 'About', url: '/about' }],
}));

app.get('/contact', (req, res) => render(res, 'contact', {
  preService: services.some((s) => s.slug === req.query.service) ? req.query.service : '',
  preTown: towns.some((t) => t.slug === req.query.town) ? req.query.town : '',
  title: 'Contact Travers Group | Free Estimates | (508) 888-9432',
  description: 'Request a free estimate for tree work, patios, retaining walls, demolition or firewood delivery. Call (508) 888-9432 or visit 152 Cranberry Highway, Bourne, MA.',
  breadcrumbs: [{ name: 'Contact', url: '/contact' }],
}));

// ---------- Leads -> GoHighLevel ----------
const hits = new Map(); // simple per-IP limiter: 8 submissions / 15 min
function limited(ip) {
  const now = Date.now(), win = 15 * 60 * 1000;
  const arr = (hits.get(ip) || []).filter((t) => now - t < win);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 8;
}
const svcBySlug = Object.fromEntries(services.map((s) => [s.slug, s]));
const townBySlug = Object.fromEntries(towns.map((t) => [t.slug, t]));
app.post('/api/lead', async (req, res) => {
  const b = req.body || {};
  const wantsJson = (req.headers.accept || '').includes('application/json');
  const done = () => (wantsJson ? res.json({ ok: true }) : res.redirect(303, '/contact?sent=1'));
  const fail = (status, msg) => (wantsJson ? res.status(status).json({ ok: false, error: msg }) : res.status(status).send(msg));
  if (b.company_website) return done(); // honeypot
  if (limited(req.ip)) return fail(429, `Too many requests — please call ${biz.phone}.`);
  const clean = (v, n = 200) => String(v || '').trim().slice(0, n);
  const t = townBySlug[clean(b.town, 60)];
  const lead = {
    name: clean(b.name, 80), phone: clean(b.phone, 30), email: clean(b.email, 120),
    address: clean(b.address, 160), zip: clean(b.zip, 10) || (t && t.zip) || '',
    town: t ? t.name : clean(b.town, 60), service: clean(b.service, 60),
    message: clean(b.message, 1500), page: clean(b.page, 300), contactPref: clean(b.contact_pref, 20),
    urgent: b.urgent === 'yes' || b.urgent === true,
  };
  lead.serviceName = svcBySlug[lead.service] ? svcBySlug[lead.service].name : lead.service;
  const digits = lead.phone.replace(/\D/g, '');
  if (!lead.name || digits.length < 10) return fail(400, 'Please include your name and a 10-digit phone number.');
  try {
    await sendLead(lead);
    recordLead(lead);
    console.log('lead ok', lead.service, lead.town);
    return done();
  } catch (e) {
    console.error('LEAD FAILED', e.message, JSON.stringify(lead));
    return fail(502, `Sorry — we could not submit that. Please call ${biz.phone}.`);
  }
});

// ---------- Legacy GHL URL redirects (preserve rankings) ----------
const legacy = {
  '/home': '/', '/about-us': '/about', '/our-blog': '/', '/blog': '/',
  '/Tree': '/services/tree-service', '/tree': '/services/tree-service',
  '/patio': '/services/patios-walkways', '/retaining': '/services/retaining-walls',
  '/demo': `${DEMO_SITE}/`, '/firewood': '/services/firewood-delivery',
};
Object.entries(legacy).forEach(([from, to]) => app.get(from, (req, res) => res.redirect(301, to)));

// ---------- Admin (token-protected): report preview/send, stats, article test ----------
const tokenOk = (req) => process.env.REPORT_TOKEN && req.query.token === process.env.REPORT_TOKEN;
app.get('/api/stats', (req, res) => (tokenOk(req) ? res.json(summary(7)) : res.status(404).end()));
app.get('/api/report/preview', async (req, res) => {
  if (!tokenOk(req)) return res.status(404).end();
  const r = await report.build({ siteUrl: SITE_URL });
  res.type('html').send(r.html);
});
app.post('/api/report/send', async (req, res) => {
  if (!tokenOk(req)) return res.status(404).end();
  try { res.json({ ok: true, ...(await report.send({ siteUrl: SITE_URL })) }); } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
app.post('/api/articles/generate', async (req, res) => {
  if (!tokenOk(req)) return res.status(404).end();
  try {
    const a = await articles.generate({ biz, services: services.filter((s) => !isDemo(s)), towns });
    res.json({ ok: true, url: a ? SITE_URL + artUrl(a) : null });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

// ---------- SEO ----------
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const urls = ['/', '/services', '/service-areas', '/about', '/contact'];
  const local = services.filter((s) => !isDemo(s));
  local.forEach((s) => urls.push(svcUrl(s)));
  towns.forEach((t) => urls.push(townUrl(t)));
  local.forEach((s) => towns.forEach((t) => urls.push(stUrl(s, t))));
  urls.push('/articles');
  articles.list().forEach((a) => urls.push(artUrl(a)));
  const today = new Date().toISOString().slice(0, 10);
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${SITE_URL}${u === '/' ? '' : u}</loc><lastmod>${today}</lastmod><priority>${u === '/' ? '1.0' : u.split('/').length > 3 ? '0.6' : '0.8'}</priority></url>`).join('\n') +
    `\n</urlset>\n`
  );
});

// Trailing-slash normalization
app.use((req, res, next) => {
  if (req.path.length > 1 && req.path.endsWith('/')) return res.redirect(301, req.path.slice(0, -1));
  next();
});

app.use((req, res) => res.status(404).render('404', {
  title: 'Page not found | Travers Group', description: '', canonical: SITE_URL, breadcrumbs: [], noindex: true,
}));

app.listen(PORT, () => console.log(`Travers Group site on :${PORT}`));

// ---------- Background jobs: SEO articles (Mon/Wed/Fri) + weekly report (Mon 8 AM ET) ----------
articles.start({ biz, services: services.filter((s) => !isDemo(s)), towns });
report.start({ siteUrl: SITE_URL });
