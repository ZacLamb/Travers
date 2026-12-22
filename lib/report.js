// Weekly website report for Travers Group + Travers Demolition.
// Sent every Monday at 8 AM Eastern to REPORT_TO (default traversgroupma@gmail.com),
// as an email through the Travers Group GoHighLevel sub-account.
//
// Env:
//   REPORT_TO            recipient, default traversgroupma@gmail.com
//   REPORT_TOKEN         shared secret for /api/report/* and the demolition site's /api/stats
//   DEMO_SITE_URL        default https://www.traversdemolition.com
//   GHL_API + LOCATION_ID   (already set for leads) — the token also needs the
//                        conversations/message.write scope to send email
//   GSC_SERVICE_ACCOUNT  optional: Google service-account JSON with access to both
//                        Search Console properties, to add Google clicks/impressions
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { summary, DATA_DIR } = require('./stats');
const articles = require('./articles');

const TO = process.env.REPORT_TO || 'traversgroupma@gmail.com';
const DEMO = (process.env.DEMO_SITE_URL || 'https://www.traversdemolition.com').replace(/\/$/, '');
const STATE = path.join(DATA_DIR, 'report.json');
const API = 'https://services.leadconnectorhq.com';
const env = (...n) => n.map((k) => (process.env[k] || '').trim()).find(Boolean) || '';
const TOKEN = env('GHL_API', 'GHL_PIT', 'ghl', 'GHL', 'GHL_TOKEN', 'GHL_API_KEY');
const LOCATION_ID = env('GHL_LOCATION_ID', 'LOCATION_ID', 'location_id');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtDay = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const change = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%` : a ? 'new' : '–');

// ---------- Google Search Console (optional) ----------
async function gscToken() {
  const sa = JSON.parse(process.env.GSC_SERVICE_ACCOUNT);
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('GSC token failed: ' + JSON.stringify(j).slice(0, 200));
  return j.access_token;
}

async function gsc(property, from, to) {
  if (!process.env.GSC_SERVICE_ACCOUNT) return null;
  try {
    const tok = await gscToken();
    const q = async (body) => {
      const r = await fetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`, {
        method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(JSON.stringify(j).slice(0, 200));
      return j.rows || [];
    };
    const [total] = await q({ startDate: from, endDate: to });
    const queries = await q({ startDate: from, endDate: to, dimensions: ['query'], rowLimit: 8 });
    return { clicks: total ? total.clicks : 0, impressions: total ? total.impressions : 0, position: total ? total.position : null, queries };
  } catch (e) {
    console.error('report: search console failed for', property, e.message);
    return null;
  }
}

// ---------- Build ----------
async function demoStats() {
  try {
    const r = await fetch(`${DEMO}/api/stats?token=${encodeURIComponent(process.env.REPORT_TOKEN || '')}`);
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch (e) {
    console.error('report: demolition stats unavailable', e.message);
    return null;
  }
}

function siteBlock(name, url, s, g, extra = '') {
  if (!s) return `<h2 style="font:600 20px Arial;margin:28px 0 6px">${esc(name)}</h2><p style="color:#86868b">Stats were not available this week.</p>`;
  const c = s.current; const p = s.previous;
  const row = (label, a, b) => `<tr><td style="padding:6px 0;color:#424245">${label}</td><td style="padding:6px 0;text-align:right;font-weight:700">${a}</td><td style="padding:6px 0 6px 12px;text-align:right;color:#86868b">${b}</td></tr>`;
  const list = (items, fmt) => (items.length ? `<ul style="margin:6px 0 0;padding-left:18px;color:#424245">${items.map((x) => `<li>${fmt(x)}</li>`).join('')}</ul>` : '<p style="color:#86868b;margin:6px 0 0">None this week.</p>');
  return `
  <h2 style="font:600 20px Arial;margin:28px 0 4px">${esc(name)}</h2>
  <p style="margin:0 0 10px;color:#86868b"><a href="${url}" style="color:#b5551b">${esc(url.replace(/^https?:\/\//, ''))}</a></p>
  <table style="width:100%;border-collapse:collapse;font:15px Arial">
    ${row('Website visits (page views)', c.views, change(c.views, p.views) + ' vs prior week')}
    ${row('Estimate requests from the website', c.leads, change(c.leads, p.leads) + ' vs prior week')}
    ${g ? row('Google search clicks', g.clicks, '') + row('Times shown in Google search', g.impressions, g.position ? 'avg. position ' + g.position.toFixed(1) : '') : ''}
  </table>
  <h3 style="font:600 15px Arial;margin:16px 0 0">Estimate requests</h3>
  ${list(c.leadList, (l) => `${fmtDay(l.day)}: ${esc(l.service || 'General')}${l.town ? ' · ' + esc(l.town) : ''}${l.urgent ? ' · <strong>urgent</strong>' : ''}`)}
  <h3 style="font:600 15px Arial;margin:16px 0 0">Most-visited pages</h3>
  ${list(c.topPages.slice(0, 6), ([pg, n]) => `${esc(pg)} (${n})`)}
  ${c.topRefs.length ? `<h3 style="font:600 15px Arial;margin:16px 0 0">Where visitors came from</h3>${list(c.topRefs.slice(0, 5), ([r, n]) => `${esc(r)} (${n})`)}` : ''}
  ${g && g.queries.length ? `<h3 style="font:600 15px Arial;margin:16px 0 0">Top Google searches</h3>${list(g.queries, (q) => `${esc(q.keys[0])}: ${q.clicks} clicks, ${q.impressions} views`)}` : ''}
  ${extra}`;
}

async function build({ siteUrl }) {
  const group = summary(7);
  const demo = await demoStats();
  const { from, to } = group.current;
  const [gGroup, gDemo] = await Promise.all([gsc('sc-domain:traversgroupma.com', from, to), gsc('sc-domain:traversdemolition.com', from, to)]);
  const newArticles = articles.list().filter((a) => a.date >= from && a.date <= to);
  const artBlock = `<h3 style="font:600 15px Arial;margin:16px 0 0">New articles published</h3>${newArticles.length
    ? `<ul style="margin:6px 0 0;padding-left:18px">${newArticles.map((a) => `<li><a href="${siteUrl}/articles/${a.slug}" style="color:#b5551b">${esc(a.title)}</a></li>`).join('')}</ul>`
    : '<p style="color:#86868b;margin:6px 0 0">None this week.</p>'}`;
  const subject = `Travers weekly website report: ${fmtDay(from)} – ${fmtDay(to)}`;
  const html = `<div style="max-width:620px;margin:0 auto;font:15px/1.5 Arial;color:#1d1d1f">
  <p style="font:700 13px Arial;letter-spacing:1.5px;color:#b5551b;text-transform:uppercase;margin:0">Weekly website report</p>
  <h1 style="font:700 26px Arial;margin:4px 0 0">${fmtDay(from)} – ${fmtDay(to)}</h1>
  ${siteBlock('Travers Group', siteUrl, group, gGroup, artBlock)}
  ${siteBlock('Travers Demolition', DEMO, demo, gDemo)}
  <p style="margin:32px 0 0;color:#86868b;font-size:13px">Visits count real browsers only (search engine bots are left out). Every estimate request is also in your CRM with the customer's details.<br>Prepared by Revenue Generating Solutions.</p>
  </div>`;
  return { subject, html };
}

// ---------- Send through GHL ----------
async function ghl(method, p, body) {
  const r = await fetch(API + p, { method, headers: { Authorization: `Bearer ${TOKEN}`, Version: '2021-07-28', 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`GHL ${method} ${p} ${r.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : {};
}

async function send(ctx) {
  if (!TOKEN || !LOCATION_ID) throw new Error('GHL_API / LOCATION_ID not set');
  const { subject, html } = await build(ctx);
  const up = await ghl('POST', '/contacts/upsert', { locationId: LOCATION_ID, email: TO, firstName: 'Travers', lastName: 'Weekly Report', tags: ['weekly report recipient'] });
  const contactId = up.contact && up.contact.id;
  if (!contactId) throw new Error('could not upsert report contact');
  await ghl('POST', '/conversations/messages', { type: 'Email', contactId, subject, html, emailTo: TO });
  console.log('report: sent to', TO);
  return { subject };
}

let busy = false;
async function tick(ctx) {
  if (busy) return;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  if (p.weekday !== 'Mon' || Number(p.hour) < 8) return;
  const today = `${p.year}-${p.month}-${p.day}`;
  let state = {};
  try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
  if (state.lastSent === today) return;
  busy = true;
  try {
    await send(ctx);
    fs.writeFileSync(STATE, JSON.stringify({ lastSent: today }));
  } catch (e) {
    console.error('report: send failed', e.message);
  } finally { busy = false; }
}

function start(ctx) {
  setInterval(() => tick(ctx), 20 * 60 * 1000).unref();
  setTimeout(() => tick(ctx), 60 * 1000).unref();
}

module.exports = { build, send, start };
