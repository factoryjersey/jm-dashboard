// Pulls recent months from Typeform, GA4 and Google Ads, and copies the old dashboard's
// stored data once. Each source is independent: one failing never blocks the others.
import { OAuth2Client } from 'google-auth-library';
import { pool, tx, upsertMetric } from './db.js';
import { fillZeros, siteRows, keepHighest } from './public/periods.js';

const env = process.env;
const LIVE_FROM = env.LIVE_FROM || '2026-09-01'; // earlier months are verified history
const TYPEFORM_FROM = '2023-05-01'; // the forms went live in late April 2023, so April is not a full month
const today = () => new Date().toISOString().slice(0, 10);

async function getJson(url, opts = {}) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(30000) });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${new URL(url).host} returned ${r.status}: ${JSON.stringify(body?.error ?? body?.[0]?.error ?? body).slice(0, 400)}`);
  return body;
}

async function googleToken(prefix) {
  const o = new OAuth2Client({ clientId: env[`${prefix}_CLIENT_ID`], clientSecret: env[`${prefix}_CLIENT_SECRET`] });
  o.setCredentials({ refresh_token: JSON.parse(env[`${prefix}_CLIENT_JSON`]).refresh_token });
  return (await o.getAccessToken()).token;
}

const jerseyMonth = iso => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Jersey', year: 'numeric', month: '2-digit' })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-01`;
};

// Answers are only looked at to skip our own test entries. Nothing personal is stored.
const isTest = r => (r.answers ?? []).some(a => a.type === 'email' && /@factory\.je$|^test@test\.com$/i.test(a.email ?? ''));

async function countForm(form) {
  const counts = {};
  let before = '';
  for (;;) {
    const d = await getJson(`https://api.typeform.com/forms/${form}/responses?page_size=1000&response_type=completed${before && `&before=${before}`}`,
      { headers: { Authorization: `Bearer ${env.TYPEFORM_PAT}` } });
    for (const r of d.items) if (!isTest(r)) {
      const m = jerseyMonth(r.submitted_at);
      counts[m] = (counts[m] ?? 0) + 1;
    }
    if (d.items.length < 1000) return counts;
    before = d.items.at(-1).token;
  }
}

// Typeform is the source of truth for every form, so its counts outrank all others (rank 0).
// A metric can add up several forms: the application form was replaced in September 2024.
async function typeform() {
  const headers = { Authorization: `Bearer ${env.TYPEFORM_PAT}` };
  const forms = { applications: env.TYPEFORM_APPLICATION_FORMS || 'xDagRbI6,LNj4SAWp', contacts: env.TYPEFORM_CONTACT_FORM, callbacks: env.TYPEFORM_CALLBACK_FORM };
  const list = v => Object.entries(v).sort().map(([m, n]) => `${m.slice(0, 7)}=${n}`).join(' ');
  const out = [], used = [];
  for (const [metric, ids] of Object.entries(forms)) {
    if (!ids) continue;
    const total = {};
    for (const id of ids.split(',')) {
      const counts = await countForm(id);
      for (const [m, n] of Object.entries(counts)) total[m] = (total[m] ?? 0) + n;
      out.push(`${metric} ${id}: ${list(counts)}`);
      used.push(id);
    }
    const months = Object.entries(fillZeros(total, jerseyMonth(new Date().toISOString()))).filter(([m]) => m >= TYPEFORM_FROM);
    await tx(async c => {
      const { rows } = await c.query("SELECT month, value FROM metrics WHERE metric = $1 AND source = 'Typeform' AND value IS NOT NULL", [metric]);
      const held = Object.fromEntries(rows.map(r => [r.month, r.value])), kept = keepHighest(held, Object.fromEntries(months));
      const fell = Object.keys(held).filter(k => kept[k] > (total[k] ?? 0));
      if (fell.length) out.push(`${metric}: Typeform now holds fewer entries, earlier total kept for ${fell.map(k => k.slice(0, 7)).join(' ')}`);
      for (const [month, value] of Object.entries(kept)) await upsertMetric(c, { month, metric, value, source: 'Typeform', rank: 0 });
    });
  }
  // Name any other application form that has responses, so a new one is not missed.
  const all = await getJson('https://api.typeform.com/forms?page_size=200', { headers });
  for (const f of all.items.filter(f => !used.includes(f.id) && /appl|draft/i.test(f.title))) {
    const r = await getJson(`https://api.typeform.com/forms/${f.id}/responses?page_size=1&response_type=completed`, { headers });
    if (r.total_items) out.push(`not counted: ${f.id} "${f.title}" ${r.total_items} responses`);
  }
  return out.join(' | ');
}

async function ga4() {
  const token = await googleToken('GA4');
  const run = body => getJson(`https://analyticsdata.googleapis.com/v1beta/properties/${env.GA4_PROPERTY_ID || '360955693'}:runReport`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ limit: 10000, ...body }) });
  const month = v => `${v.slice(0, 4)}-${v.slice(4, 6)}-01`;
  const totals = await run({ dateRanges: [{ startDate: LIVE_FROM, endDate: today() }], dimensions: [{ name: 'yearMonth' }], metrics: [{ name: 'sessions' }, { name: 'totalUsers' }] });
  const ch = await run({ dateRanges: [{ startDate: '2023-09-01', endDate: today() }], dimensions: [{ name: 'yearMonth' }, { name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }] });
  await tx(async c => {
    for (const r of totals.rows ?? []) for (const [i, metric] of ['sessions', 'users'].entries())
      await upsertMetric(c, { month: month(r.dimensionValues[0].value), metric, value: +r.metricValues[i].value, source: 'GA4', rank: 2 });
    if (ch.rows?.length) await c.query('DELETE FROM channels');
    for (const r of ch.rows ?? []) await c.query('INSERT INTO channels VALUES ($1,$2,$3)', [month(r.dimensionValues[0].value), r.dimensionValues[1].value, +r.metricValues[0].value]);
  });
  return `${totals.rows?.length ?? 0} months, ${ch.rows?.length ?? 0} channel rows`;
}

async function googleAds() {
  const token = await googleToken('GOOGLE_ADS');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  if (env.GOOGLE_ADS_DEVELOPER_TOKEN) headers['developer-token'] = env.GOOGLE_ADS_DEVELOPER_TOKEN;
  const query = `SELECT segments.month, metrics.cost_micros, metrics.clicks, metrics.impressions FROM customer WHERE segments.date BETWEEN '${LIVE_FROM}' AND '${today()}'`;
  const data = await getJson(`https://googleads.googleapis.com/${env.GOOGLE_ADS_API_VERSION || 'v26'}/customers/${env.GOOGLE_ADS_CUSTOMER_ID || '1387152731'}/googleAds:searchStream`,
    { method: 'POST', headers, body: JSON.stringify({ query }) });
  const rows = data.flatMap(b => b.results ?? []);
  await tx(async c => {
    for (const r of rows) for (const [metric, value] of [['ad_spend', Math.round(+(r.metrics.costMicros ?? 0) / 1e4) / 100], ['ad_clicks', +(r.metrics.clicks ?? 0)], ['ad_impressions', +(r.metrics.impressions ?? 0)]])
      await upsertMetric(c, { month: r.segments.month, metric, value, source: 'Google Ads', rank: 2 });
  });
  return `${rows.length} months`;
}

// Meta reports only the months in which ads ran.
async function meta() {
  const q = new URLSearchParams({ level: 'account', time_increment: 'monthly', fields: 'spend,impressions,inline_link_clicks', time_range: JSON.stringify({ since: LIVE_FROM, until: today() }), limit: '100' });
  const { data } = await getJson(`https://graph.facebook.com/${env.META_API_VERSION || 'v26.0'}/act_${env.META_AD_ACCOUNT_ID.replace(/^act_/, '')}/insights?${q}`, { headers: { Authorization: `Bearer ${env.META_ACCESS_TOKEN}` } });
  await tx(async c => {
    for (const r of data) for (const [metric, value] of [['meta_spend', +(r.spend ?? 0)], ['meta_clicks', +(r.inline_link_clicks ?? 0)], ['meta_impressions', +(r.impressions ?? 0)]])
      await upsertMetric(c, { month: `${r.date_start.slice(0, 7)}-01`, metric, value, source: 'Meta', rank: 2 });
  });
  return `${data.length} months`;
}

// The website's own forms, which run beside Typeform and are added to it. The site keeps monthly totals and sends no
// personal data. If a request fails nothing is written, so the last figures stay.
async function siteForms() {
  const to = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Jersey' }).format(new Date());
  const { months } = await getJson(`${env.SITE_ENQUIRIES_URL}?${new URLSearchParams({ from: LIVE_FROM, to })}`, { headers: { Authorization: `Bearer ${env.SITE_ENQUIRIES_TOKEN}` } });
  const rows = siteRows(months);
  await tx(async c => {
    await c.query('DELETE FROM site_forms WHERE month >= $1', [LIVE_FROM]);
    for (const r of rows) await c.query('INSERT INTO site_forms VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [r.month, r.metric, r.form_id, r.name, r.source, r.campaign, r.ad, r.completed, r.unfinished]);
  });
  return `${rows.reduce((n, r) => n + r.completed, 0)} completed, ${rows.reduce((n, r) => n + r.unfinished, 0)} unfinished`;
}

// The old dashboard's file is wiped whenever it redeploys, so keep its raw answers.
// /api/stats only reads its stored data; the live endpoints are not called.
async function legacy() {
  if ((await pool.query('SELECT 1 FROM legacy_snapshot LIMIT 1')).rowCount) return 'already copied';
  const paths = ['/api/imports'];
  for (let y = 2018; y <= new Date().getFullYear(); y++) for (let q = 0; q <= 4; q++) paths.push(`/api/stats?year=${y}&quarter=${q}`);
  const got = [];
  for (const p of paths) got.push([p, await getJson(env.OLD_DASHBOARD_URL.replace(/\/$/, '') + p)]);
  await tx(async c => { for (const [p, d] of got) await c.query('INSERT INTO legacy_snapshot (path, payload) VALUES ($1,$2)', [p, JSON.stringify(d)]); });
  const values = got.filter(([p]) => p.endsWith('quarter=0')).reduce((n, [, d]) => n + Object.values(d.byMonth ?? {}).reduce((a, m) => a + Object.keys(m).length, 0), 0);
  return `${got.length} responses holding ${values} monthly values`;
}

const SOURCES = [
  ['Old dashboard', legacy, () => env.OLD_DASHBOARD_URL],
  ['Typeform', typeform, () => env.TYPEFORM_PAT],
  ['Website forms', siteForms, () => env.SITE_ENQUIRIES_URL && env.SITE_ENQUIRIES_TOKEN],
  ['GA4', ga4, () => env.GA4_CLIENT_JSON],
  ['Google Ads', googleAds, () => env.GOOGLE_ADS_CLIENT_JSON],
  ['Meta', meta, () => env.META_ACCESS_TOKEN && env.META_AD_ACCOUNT_ID],
];

let running = null;
export function syncAll() {
  running ??= (async () => {
    const results = [];
    for (const [source, fn, configured] of SOURCES) {
      if (!configured()) continue;
      let ok = true, detail;
      try { detail = await fn(); } catch (e) { ok = false; detail = e.message; }
      console.log(`sync ${source}: ${ok ? 'ok' : 'FAILED'} ${detail}`);
      await pool.query('INSERT INTO sync_runs (source, ok, detail) VALUES ($1,$2,$3)', [source, ok, detail]);
      results.push({ source, ok, detail });
    }
    return results;
  })().finally(() => { running = null; });
  return running;
}
