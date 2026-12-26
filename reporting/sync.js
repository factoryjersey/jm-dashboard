// Pulls recent months from Typeform, GA4 and Google Ads, and copies the old dashboard's
// stored data once. Each source is independent: one failing never blocks the others.
import { OAuth2Client } from 'google-auth-library';
import { pool, tx, upsertMetric } from './db.js';
import { fillZeros } from './public/periods.js';

const env = process.env;
const LIVE_FROM = env.LIVE_FROM || '2026-09-01'; // earlier months are verified history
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
const isTest = r => (r.answers ?? []).some(a => a.type === 'email' && /@factory\.je$/i.test(a.email ?? ''));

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

async function typeform() {
  const forms = { applications: env.TYPEFORM_APPLICATION_FORM || 'xDagRbI6', contacts: env.TYPEFORM_CONTACT_FORM, callbacks: env.TYPEFORM_CALLBACK_FORM };
  const out = [];
  for (const [metric, form] of Object.entries(forms)) {
    if (!form) continue;
    const counts = fillZeros(await countForm(form), jerseyMonth(new Date().toISOString()));
    const from = metric === 'applications' ? LIVE_FROM : '2000-01-01';
    const months = Object.entries(counts).filter(([m]) => m >= from);
    await tx(async c => { for (const [month, value] of months) await upsertMetric(c, { month, metric, value, source: 'Typeform', rank: 2 }); });
    out.push(`${metric}: ${months.map(([m, v]) => `${m.slice(0, 7)}=${v}`).sort().join(' ')}`);
  }
  const list = await getJson('https://api.typeform.com/forms?page_size=200', { headers: { Authorization: `Bearer ${env.TYPEFORM_PAT}` } });
  out.push('forms: ' + list.items.map(f => `${f.id} "${f.title}"`).join('; '));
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
  ['GA4', ga4, () => env.GA4_CLIENT_JSON],
  ['Google Ads', googleAds, () => env.GOOGLE_ADS_CLIENT_JSON],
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
