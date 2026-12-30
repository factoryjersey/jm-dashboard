import { model, months, shift, lastYear, label, shortMonth, quarterOf, addMonths, startOf, listed, jmQuarter, WEIGHTED, SALES, ROUTES, READINGS, START } from './periods.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = v => Math.round(v).toLocaleString('en-GB');
const gbp = v => '£' + num(v);
const gbp2 = v => '£' + v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dec = v => v.toFixed(2);
const rate = v => v.toFixed(1) + '%';
const signed = f => v => (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v));
const mil = v => '£' + (v / 1e6).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + 'm';

const METRICS = {
  applications: { name: 'Online applications', f: num, up: 'good' },
  contacts: { name: 'Contact form enquiries', f: num, up: 'good' },
  callbacks: { name: 'Callback requests', f: num, up: 'good' },
  sessions: { name: 'Website sessions', f: num, up: 'good' },
  conversion: { name: 'Applications per 100 sessions', f: dec, up: 'good' },
  ad_impressions: { name: 'Google Ads impressions', f: num },
  ad_clicks: { name: 'Google Ads clicks', f: num, up: 'good' },
  ad_spend: { name: 'Google Ads spend', f: gbp },
  cpc: { name: 'Cost per click', f: gbp2, up: 'bad' },
  meta_impressions: { name: 'Meta impressions', f: num },
  meta_clicks: { name: 'Meta link clicks', f: num, up: 'good' },
  meta_spend: { name: 'Meta spend', f: gbp },
  media_spend: { name: 'Media spend invoiced', f: gbp },
  enquiries: { name: 'Enquiries', f: num, up: 'good', group: 'New business' },
  quotes_issued: { name: 'Quotes issued', f: num, up: 'good', group: 'New business' },
  quotes_secured: { name: 'Quotes secured', f: num, up: 'good', group: 'New business' },
  strike_rate: { name: 'Strike rate', f: rate, up: 'good', group: 'New business' },
  new_premium: { name: 'New business premium', f: gbp, up: 'good', group: 'New business' },
  buildings_insured: { name: 'Buildings sum insured', f: mil, group: 'New business' },
  contents_insured: { name: 'Contents sum insured', f: mil, group: 'New business' },
  other_insured: { name: 'Other sum insured', f: mil, group: 'New business' },
  quoted_premium: { name: 'Premium quoted', f: gbp, group: 'New business' },
  quoted_sum_insured: { name: 'Sum insured quoted', f: mil, group: 'New business' },
  quotes_buildings: { name: 'Quotes with buildings cover', f: num, group: 'New business' },
  index_linking: { name: 'Index linking take-up', f: rate, group: 'New business' },
  renewals_invited: { name: 'Renewals invited', f: num, group: 'Renewals' },
  premium_invited: { name: 'Premium invited', f: gbp, group: 'Renewals' },
  renewals_secured: { name: 'Policies renewed', f: num, up: 'good', group: 'Renewals' },
  retention: { name: 'Retention rate', f: rate, up: 'good', group: 'Renewals' },
  policies_lost: { name: 'Policies lost', f: num, up: 'bad', group: 'Renewals' },
  premium_lost: { name: 'Premium lost', f: gbp, up: 'bad', group: 'Renewals' },
  net_policies: { name: 'Net policies gained or lost', f: signed(num), up: 'good', group: 'Overall position' },
  net_premium: { name: 'Net premium gained or lost', f: signed(gbp), up: 'good', group: 'Overall position' },
  policy_count: { name: 'Policies in force', f: num, up: 'good', group: 'Overall position' },
  total_sums_insured: { name: 'Total sums insured', f: mil, group: 'Overall position' },
  gwp: { name: 'Gross written premium', f: gbp, up: 'good', group: 'Overall position' },
  route_total: { name: 'All enquiries, monthly reports', f: num },
  route_referral: { name: 'Referral enquiries', f: num },
  route_digital: { name: 'Digital enquiries', f: num },
  route_offline: { name: 'Offline enquiries', f: num },
  route_other: { name: 'Other enquiries', f: num },
};
const MARKETING = Object.keys(METRICS).filter(k => !METRICS[k].group && !ROUTES.includes(k));
const KPIS = ['applications', 'sessions', 'conversion', 'ad_spend', 'media_spend'];
const SALES_KPIS = ['quotes_issued', 'strike_rate', 'new_premium', 'retention', 'net_premium'];
// Before March 2024 Jersey Mutual reported new business only.
const QUOTE_KPIS = ['quotes_issued', 'quotes_secured', 'strike_rate', 'quoted_premium', 'quoted_sum_insured'];
const NEW_SYSTEM = '2024-03-01';

const NA = '<span class="na">n/a</span>';

let data, M, p;
const isYear = () => p.view === 'year';
// A year view counts every digital enquiry, from before the online form too.
const nameOf = k => isYear() && k === 'applications' ? 'Digital enquiries' : METRICS[k].name;
const AT_LEAST = '<small>at least</small>';
const running = x => M.get(x, 'applications').status === 'progress';
// 'January to November' for the months of a year up to key.
const upTo = (key, long = true) => { const m = long ? monthName(key).split(' ')[0] : shortMonth(key); return key.slice(5, 7) === '01' ? m : `${long ? 'January' : 'Jan'} to ${m}`; };

// Rates move in percentage points, net figures by an amount, everything else in per cent.
const flat = (metric, v) => Math.abs(v) < (metric in WEIGHTED ? .05 : .5);
const moved = (metric, v) => {
  if (v == null) return null;
  if (flat(metric, v)) return 'No change';
  const n = Math.abs(v), size = metric in WEIGHTED ? `${n.toFixed(1)} points` : metric === 'net_premium' ? gbp(n) : metric === 'net_policies' ? num(n) : `${n.toFixed(0)}%`;
  return `${v > 0 ? 'Up' : 'Down'} ${size}`;
};
const tone = (metric, v) => {
  const up = METRICS[metric].up;
  return !up || v == null || flat(metric, v) ? '' : (v > 0) === (up === 'good') ? 'good' : 'bad';
};
const show = (per, metric) => { const g = M.get(per, metric); return g.value == null ? (per.view === 'year' ? NA : '–') : METRICS[metric].f(g.value); };

// The running year is compared over its finished months only.
function toDateLine(metric, g) {
  const t = M.toDate(p, metric), y = label(lastYear(p)), end = g.to < M.thisMonth ? `<div class="c">To the end of ${monthName(g.to).split(' ')[0]}</div>` : '';
  return end + (t?.change == null ? `<div class="c">No full figure for the same months of ${y}</div>` : `<div class="c"><b class="${tone(metric, t.change)}">${moved(metric, t.change)}</b> on ${upTo(t.to, false)} ${y}</div>`);
}
function kpi(metric) {
  const g = M.get(p, metric), ly = lastYear(p), pr = shift(p, -1);
  const line = (base, name) => {
    const c = M.change(p, base, metric);
    return c == null ? '' : `<div class="c"><b class="${tone(metric, c)}">${moved(metric, c)}</b> on ${esc(name)}</div>`;
  };
  const avg = M.sinceStart(p, metric);
  const five = avg?.change == null ? '' : `<div class="c"><b class="${tone(metric, avg.change)}">${moved(metric, avg.change)}</b> on average since ${label(avg.from, false)}</div>`;
  const under = g.status === 'missing' ? `<div class="c">${esc(g.note ?? (metric === 'media_spend' ? 'No invoices loaded' : 'Not recorded'))}</div>`
    : isYear() && g.status === 'progress' ? toDateLine(metric, g)
    : g.status === 'progress' ? '<div class="c">So far, period still running</div>'
    : g.status === 'partial' ? `<div class="c">${esc(g.note)}</div>`
    : line(ly, label(ly, false)) + (p.view === 'quarter' ? line(pr, label(pr, false)) : '') + five || `<div class="c">${isYear() && (g.min || M.get(ly, metric).min) ? `Not compared, as ${g.min ? label(p) : label(ly)} is a minimum` : isYear() && M.get(ly, metric).note ? `${label(ly)} is incomplete, so not compared` : 'Nothing earlier to compare'}</div>`;
  return `<div class="kpi"><dt>${nameOf(metric)}</dt><dd><div class="v">${show(p, metric)}</div>${g.min ? '<div class="c">At least. Some months counted only quotes</div>' : ''}${under}</dd></div>`;
}

function lede() {
  const a = M.get(p, 'applications'), c = M.change(p, lastYear(p), 'applications'), ly = M.get(lastYear(p), 'applications');
  if (a.value == null) {
    const q = M.get(p, 'quotes_issued');
    return `Online applications are not recorded for this period.${q.value != null ? ` Jersey Mutual issued ${num(q.value)} quotes${q.status === 'partial' ? ` (${q.note})` : ''}.` : ''}`;
  }
  if (isYear() && a.status === 'progress') {
    const t = M.toDate(p, 'applications');
    return `${num(a.value)} digital enquiries so far in ${label(p)}.${t ? ` ${upTo(t.to)} had ${num(t.value)}, ${moved('applications', t.change).toLowerCase()} on ${num(t.last)} in the same months of ${label(lastYear(p))}.` : ''}`;
  }
  if (a.status === 'progress') return `${num(a.value)} online applications so far. This period is still running, so it is not compared with earlier ones.`;
  let s = `${a.min ? 'At least ' : ''}${num(a.value)} ${isYear() ? 'digital enquiries' : 'online applications'}`;
  if (a.min || ly.min) return `${s}.${ly.value == null ? '' : ` ${label(lastYear(p))} had ${ly.min ? 'at least ' : ''}${num(ly.value)}.`}`;
  if (c != null) s += a.value === ly.value ? `, the same as ${label(lastYear(p))}` : `, ${a.value > ly.value ? 'up' : 'down'} from ${num(ly.value)} in ${label(lastYear(p))}`;
  const r = M.get(p, 'conversion'), rl = M.get(lastYear(p), 'conversion');
  if (r.value != null) s += `. ${dec(r.value)} in every 100 website sessions became an application` + (rl.value != null ? `, against ${dec(rl.value)} a year earlier` : '');
  return s + '.';
}

// ── Charts ──
function niceMax(v) {
  const e = 10 ** Math.floor(Math.log10(v || 1));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map(x => x * e).find(x => x >= v);
}
const charts = {};
// points: [{ label, title, on, a: {value,f,note}, b }] ; b is the lighter comparison bar.
function bars(id, points, f) {
  charts[id] = points;
  const W = 520, H = 230, L = 46, B = 26, T = 18, iw = W - L, ih = H - B - T;
  const max = niceMax(Math.max(1, ...points.flatMap(q => [q.a?.value ?? 0, q.b?.value ?? 0])));
  const y = v => T + ih * (1 - v / max), slot = iw / points.length;
  const two = points.some(q => q.b), w = Math.min(20, slot * (two ? .34 : .56));
  // Part of a quarter is drawn as an outline, so it does not read as a full total.
  const bar = (x, d, fill) => {
    const v = d?.value;
    if (!v) return '';
    const h = Math.max(1, ih * v / max), r = Math.min(4, h, w / 2), t = T + ih - h;
    return `<path ${d.status === 'partial' ? `fill="${fill}" fill-opacity=".18" stroke="${fill}" stroke-width="1.5" stroke-dasharray="4 3"` : `fill="${fill}"`} d="M${x},${T + ih}V${t + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${T + ih}z"/>`;
  };
  let s = '';
  for (const t of [0, .5, 1]) s += `<line x1="${L}" x2="${W}" y1="${y(max * t)}" y2="${y(max * t)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(max * t) + 4}" text-anchor="end">${f(max * t)}</text>`;
  points.forEach((q, i) => {
    const cx = L + slot * (i + .5), x = two ? cx - w - 1 : cx - w / 2;
    if (two) s += bar(x, q.b, 'var(--prior)');
    s += bar(two ? cx + 1 : x, q.a, 'var(--accent)');
    if (q.on && q.a.value != null) s += `<text class="on" x="${two ? cx + 1 + w / 2 : cx}" y="${y(q.a.value) - 6}" text-anchor="middle">${f(q.a.value)}</text>`;
    s += `<text class="${q.on ? 'on' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(q.label)}</text>`;
  });
  points.forEach((q, i) => {
    const say = tipLines(q).join('. ');
    s += `<rect class="hit" tabindex="0" role="img" aria-label="${esc(say)}" data-chart="${id}" data-i="${i}" x="${L + slot * i}" y="${T}" width="${slot}" height="${ih}"/>`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}">${s}</svg></div>`;
}
const partNote = pts => pts.some(q => q.a.status === 'partial' || q.b?.status === 'partial') ? '<p class="after">Dashed bars cover only part of the quarter.</p>' : '';
const tipLines = q => [q.title, ...[q.a, q.b].filter(Boolean).map(d => `${d.name}: ${d.value == null ? d.note ?? 'not recorded' : `${d.min ? 'at least ' : ''}${d.f(d.value)}`}${d.status === 'progress' ? ' so far' : d.status === 'partial' ? ` (${d.note})` : ''}`)];

// The run of periods a chart covers: a year's own months, or the periods leading up to this one.
const run = () => isYear() ? months(p).map(key => ({ view: 'month', key })) : Array.from({ length: p.view === 'quarter' ? 6 : 12 }, (_, i, n = p.view === 'quarter' ? 6 : 12) => shift(p, i - n + 1));
function trend(metric, title, sub) {
  const f = METRICS[metric].f;
  const pts = run().map(q => {
    const side = r => ({ ...isYear() ? M.inYear(r.key, metric) : M.get(r, metric), f, name: label(r, false) });
    return { label: q.view === 'quarter' ? `Q${quarterOf(q.key)} ${q.key.slice(2, 4)}` : shortMonth(q.key), title: nameOf(metric), on: !isYear() && q.key === p.key, a: side(q), b: side(lastYear(q)) };
  });
  if (pts.every(q => q.a.value == null && q.b.value == null)) return '';
  return `<section><h2>${title}</h2><p class="sub">${sub}</p>
    <div class="legend"><span><i style="background:var(--accent)"></i>${isYear() ? label(p) : p.view === 'month' ? 'Last 12 months' : 'Last 6 quarters'}</span><span><i style="background:var(--prior)"></i>${isYear() ? label(lastYear(p)) : 'Same period a year earlier'}</span></div>
    ${bars(metric, pts, f)}${partNote(pts)}</section>`;
}

// Two different measures of the same unit side by side, over the same run of periods as trend().
function pair(id, [ka, na], [kb, nb], title, sub) {
  const f = METRICS[ka].f;
  const pts = run().map(q => ({
    label: q.view === 'quarter' ? `Q${quarterOf(q.key)} ${q.key.slice(2, 4)}` : shortMonth(q.key), title: label(q), on: !isYear() && q.key === p.key,
    a: { ...M.get(q, ka), f, name: na }, b: { ...M.get(q, kb), f, name: nb } }));
  return `<section><h2>${title}</h2><p class="sub">${sub}</p>
    <div class="legend"><span><i style="background:var(--prior)"></i>${nb}</span><span><i style="background:var(--accent)"></i>${na}</span></div>
    ${bars(id, pts, f)}${partNote(pts)}</section>`;
}

const monthName = key => label({ view: 'month', key });
const monthLabel = key => label({ view: 'month', key }, false);
const monthRange = ms => ms.length === 1 ? monthName(ms[0])
  : ms.at(-1) === addMonths(ms[0], ms.length - 1) ? `${monthName(ms[0])} to ${monthName(ms.at(-1))}` : ms.length < 4 ? listed(ms.map(monthName)) : `${ms.length} months between ${monthName(ms[0])} and ${monthName(ms.at(-1))}`;
function quoteSources() {
  const q = M.quoteSources(p);
  if (!q) return '<section><h2>Where quotes came from</h2><p class="none">Jersey Mutual has not sent a source breakdown for this period.</p></section>';
  const took = q.taken != null, web = q.rows.find(r => /website/i.test(r.source))?.quotes, max = q.rows[0].quotes, out = [];
  if (q.issued != null && q.issued !== q.quotes) out.push(`This breakdown adds up to ${num(q.quotes)} quotes. Jersey Mutual reported ${num(q.issued)} issued in the same months.`);
  const forms = q.months.map(key => M.get({ view: 'month', key }, 'applications').value);
  if (web != null && forms.every(v => v != null)) out.push(`The website's forms received ${num(forms.reduce((n, v) => n + v, 0))} applications in the same time. Jersey Mutual logged ${num(web)} quotes from its website. An application does not always become a quote.`);
  return `<section><h2>Where quotes came from</h2><p class="sub">${q.spans ? `Only one breakdown covers this time. It is for ${monthRange(q.months)} as a whole` : monthRange(q.months)}, as logged by Jersey Mutual.</p>
    ${meterTable(['Source', 'Quotes', 'Share', ...took ? ['Taken up'] : []], q.rows.map(r => [r.source, num(r.quotes), share(r.quotes, q.quotes), ...took ? [num(r.taken)] : [], r.quotes / max]))}${out.map(t => `<p class="after">${t}</p>`).join('')}</section>`;
}

// The split in Factory's own monthly reports, beside the forms Typeform counted.
function routes() {
  const total = M.get(p, 'route_total');
  if (total.value == null) return '';
  const ly = lastYear(p), before = k => M.get(ly, k).status === 'ok' ? show(ly, k) : '–', rows = ROUTES.slice(1).map(k => [k, M.get(p, k).value]);
  const max = Math.max(1, ...rows.map(r => r[1]));
  const split = meterTable(['Route', 'Enquiries', 'Share', label(ly, false), `On average since ${START_PERIOD()}`], rows.map(([k, v]) => [METRICS[k].name.replace(' enquiries', ''), num(v), share(v, total.value), before(k), averaged(k), v / max]),
    `<tfoot><tr><th>Total</th><td></td><td class="n">${num(total.value)}</td><td></td><td class="n">${before('route_total')}</td><td class="n">${averaged('route_total')}</td></tr></tfoot>`);
  return `<div><h2 class="part">Enquiries in the monthly reports</h2><p class="lede small">Factory's monthly campaign reports split enquiries by route until January 2024. They counted quotes, so digital means a quote that came from the website, Google or social media, not a completed online form.</p></div>
    <div class="two"><section><h2>How enquiries came in</h2><p class="sub">${label(p)}${total.status === 'partial' ? `, ${total.note}` : ''}.</p>${split}</section>
    ${pair('routes', ['route_digital', 'Digital enquiries, monthly reports'], ['applications', 'Online applications'], 'Digital enquiries and online applications', 'Typeform counts every completed form from May 2023. Not every form became a quote.')}</div>`;
}

function sales() {
  const last = M.latestSales(p.view);
  if (!last) return '';
  // A year with gaps still has months worth showing, so it is judged on those.
  const some = k => isYear() ? months(p).some(key => M.get({ view: 'month', key }, k).value != null) : M.get(p, k).value != null;
  const full = ['retention', 'new_premium'].some(some), both = full || p.key >= NEW_SYSTEM;
  const head = `<h2 class="part">${both ? 'Quotes, renewals and policies' : 'Quotes and new business'}</h2>`;
  if (!SALES.some(some)) return `<div>${head}<p class="lede small">${p.key > last.key
    ? `Jersey Mutual has not sent figures for ${label(p)} yet. The latest are for <a href="#${hash(last)}">${label(last)}</a>.` : `Jersey Mutual sent no figures for ${label(p)}.`}</p></div>`;
  const quotes = some('applications')
    ? pair('won', ['quotes_issued', 'Quotes issued'], ['applications', 'Online applications'], 'Applications and quotes', 'Online applications beside all quotes Jersey Mutual issued, from any source.')
    : trend('quotes_issued', 'Quotes issued', 'All quotes Jersey Mutual issued, from any source.');
  const premium = full ? pair('premium', ['new_premium', 'New business premium'], ['premium_lost', 'Premium lost'], 'Premium won and lost', 'New business premium beside the premium of policies that did not renew.')
    : trend('quoted_premium', 'Premium quoted', 'Total premium of the quotes issued, whether or not they were taken up.');
  return `<div>${head}<p class="lede small">From the results Jersey Mutual sends to Factory${p.view === 'quarter' ? `. This is ${jmQuarter(p.key)} in Jersey Mutual's financial year` : isYear() ? '. A year is totalled only when no month is missing' : ''}.</p></div>
    <dl class="kpis">${(full ? SALES_KPIS : QUOTE_KPIS).map(kpi).join('')}</dl>
    <div class="two">${quotes}${premium}
    ${trend('strike_rate', 'Strike rate', 'Share of quotes issued that were secured.')}${full ? trend('retention', 'Retention rate', 'Share of invited policies that renewed.') : quoteSources()}</div>
    ${full ? `<div class="two">${quoteSources()}</div>` : ''}`;
}

function sameQuarter() {
  const q = quarterOf(p.key), pts = M.periods('quarter').filter(x => quarterOf(x.key) === q && x.key <= p.key && M.get(x, 'applications').value != null)
    .map(x => ({ label: x.key.slice(0, 4), title: label(x), on: x.key === p.key, a: { ...M.get(x, 'applications'), f: num, name: 'Applications' } }));
  if (pts.length < 2) return '';
  return `<section><h2>Every Q${q} on record</h2><p class="sub">Online applications in the same quarter each year.</p>${bars('same', pts, num)}</section>`;
}

// Every calendar year with a figure. The running one is drawn as an outline.
function everyYear(metric, title, sub) {
  const pts = M.periods('year').map(x => ({ x, g: M.get(x, metric) })).filter(({ g }) => g.value != null)
    .map(({ x, g }) => ({ label: label(x), title: label(x), on: x.key === p.key, a: { ...g, status: g.status === 'progress' ? 'partial' : g.status, note: 'so far', f: METRICS[metric].f, name: nameOf(metric) } }));
  if (pts.length < 2) return '';
  return `<section><h2>${title}</h2><p class="sub">${sub}</p>${bars(`every-${metric}`, pts, METRICS[metric].f)}${pts.some(q => q.a.status === 'partial') ? '<p class="after">The dashed bar is the year so far.</p>' : ''}</section>`;
}

function channels() {
  const inP = data.channels.filter(c => months(p).includes(c.month));
  const ok = M.get(p, 'sessions').value != null && inP.length;
  let body = '<p class="none">No channel breakdown for this period.</p>';
  if (ok) {
    const sum = {}; for (const c of inP) sum[c.channel] = (sum[c.channel] ?? 0) + c.sessions;
    const list = Object.entries(sum).sort((a, b) => b[1] - a[1]), tot = list.reduce((n, x) => n + x[1], 0);
    body = meterTable(['Channel', 'Sessions', 'Share'], list.map(([k, v]) => [k, num(v), share(v, tot), v / list[0][1]]));
  }
  return `<section><h2>Where visitors came from</h2><p class="sub">Website sessions by channel, from Google Analytics.</p>${body}</section>`;
}
const share = (v, tot) => v && v / tot < .005 ? 'Under 1%' : Math.round(v / tot * 100) + '%';
const meterTable = (head, rows, foot = '') => `<table><thead><tr><th>${head[0]}</th><th class="meter"><span hidden>Bar</span></th>${head.slice(1).map(h => `<th class="n">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(r => `<tr><th scope="row">${esc(r[0])}</th><td class="meter"><i style="width:${(r.at(-1) * 100).toFixed(1)}%"></i></td>${r.slice(1, -1).map(x => `<td class="n">${x}</td>`).join('')}</tr>`).join('')}</tbody>${foot}</table>`;

// The website's own forms, once any has been used in the period.
function siteForms() {
  const { forms, ads } = M.forms(p);
  if (!forms.length) return '';
  const cells = r => `<td class="n">${num(r.completed)}</td><td class="n">${num(r.unfinished)}</td><td class="n">${rate(r.rate)}</td>`;
  const head = '<th class="n">Finished</th><th class="n">Unfinished</th><th class="n">Finish rate</th>', none = s => s === 'none' ? 'Not tagged' : s === 'other' ? 'Other' : s;
  return `<div class="two"><section><h2>How many people finish each form</h2><p class="sub">The website's own forms. Unfinished means someone gave contact details but did not send the form.</p><table>
    <thead><tr><th>Form</th>${head}</tr></thead><tbody>${forms.map(f => `<tr><th scope="row">${esc(f.name)}</th>${cells(f)}</tr>`).join('')}</tbody></table></section>
    ${ads.length ? `<section><h2>Forms that came from ads and links</h2><p class="sub">Entries that arrived through a tagged link. They are already in the totals above, except where a form is for existing members.</p><table>
    <thead><tr><th>Ad</th>${head}</tr></thead><tbody>${ads.map(a => `<tr><th scope="row">${esc(none(a.ad))}<small>${esc(none(a.source))}, ${esc(none(a.campaign))}</small></th>${cells(a)}</tr>`).join('')}</tbody></table></section>` : ''}</div>`;
}

function spend() {
  const sum = {}; for (const s of data.spend) if (months(p).includes(s.month)) sum[s.item] = (sum[s.item] ?? 0) + s.amount;
  const list = Object.entries(sum).sort((a, b) => b[1] - a[1]), tot = list.reduce((n, x) => n + x[1], 0);
  const body = list.length ? meterTable(['Item', 'Net of GST'], list.map(([k, v]) => [k, gbp(v), v / list[0][1]]), `<tfoot><tr><th>Total</th><td></td><td class="n">${gbp(tot)}</td></tr></tfoot>`)
    : '<p class="none">No media invoices are loaded for this period.</p>';
  return `<section><h2>Media spend</h2><p class="sub">From Factory's media invoices, placed in the month each one covers.${isYear() && list.length ? ` Invoices are loaded for ${monthRange([...new Set(data.spend.map(s => s.month).filter(m => months(p).includes(m)))].sort())}.` : ''}</p>${body}</section>`;
}

const part = (x, k) => {
  const g = M.get(x, k);
  if (g.min) return AT_LEAST;
  if (x.view === 'year' && g.value != null && g.to) return READINGS.includes(k) ? `<small>${esc(g.note)}</small>` : g.status === 'progress' ? `<small>${ytd(g.to)}</small>` : '';
  return g.status === 'partial' ? `<small>${esc(g.note)}</small>` : '';
};
const ytd = to => to < M.thisMonth ? `YTD to ${shortMonth(to)}` : 'YTD';
const START_PERIOD = () => ({ month: 'Jan 2021', quarter: 'Q1 2021', year: '2021' })[p.view];
const averaged = k => {
  const a = M.sinceStart(p, k);
  return a?.change == null ? '–' : `${moved(k, a.change)}${a.from.key > START ? `<small>since ${label(a.from, false)}</small>` : ''}`;
};
// A quarter inside a year view adds up digital enquiries by month, as the year does.
function inCol(c, k) {
  const l = isYear() && k === 'applications' && !running(c) ? months(c).map(key => M.inYear(key, k)) : [];
  return l.length && l.every(m => m.value != null) ? num(l.reduce((n, m) => n + m.value, 0)) + (l.some(m => m.min) ? AT_LEAST : '') : show(c, k) + part(c, k);
}
function table(all, title, sub) {
  const cols = p.view === 'quarter' ? months(p).map(key => ({ view: 'month', key })) : isYear() ? [0, 3, 6, 9].map(n => ({ view: 'quarter', key: addMonths(p.key, n) })) : [];
  // Only a quarter is set against the period before it. For a year that is last year, already shown.
  const ly = lastYear(p), pr = shift(p, -1), prev = p.view === 'quarter';
  const keys = all.filter(k => [p, ly, ...prev ? [pr] : [], ...isYear() ? cols : []].some(x => M.get(x, k).value != null));
  return `<section><h2>${title}</h2><p class="sub">${sub}</p><div class="scroll"><table>
    <thead><tr><th></th>${cols.map(c => `<th class="n hide-s">${isYear() ? `Q${quarterOf(c.key)}` : shortMonth(c.key)}</th>`).join('')}<th class="n">${label(p, false)}</th>${prev ? `<th class="n hide-s">${label(pr, false)}</th>` : ''}<th class="n">${label(ly, false)}</th><th class="n">On the year</th><th class="n">On average since ${START_PERIOD()}</th></tr></thead>
    <tbody>${keys.map(k => `<tr><th scope="row">${nameOf(k)}</th>${cols.map(c => `<td class="n hide-s">${inCol(c, k)}</td>`).join('')}<td class="n"><b>${show(p, k)}</b>${part(p, k)}</td>${prev ? `<td class="n hide-s">${show(pr, k)}${part(pr, k)}</td>` : ''}<td class="n">${show(ly, k)}${part(ly, k)}</td><td class="n">${moved(k, M.change(p, ly, k)) ?? '–'}</td><td class="n">${averaged(k)}</td></tr>`).join('')}</tbody></table></div></section>`;
}

function placements() {
  const m = +p.key.slice(5, 7), all = data.placements.filter(x => x.year === +p.key.slice(0, 4) && (isYear() || x.quarter === quarterOf(p.key)));
  const own = p.view === 'month' ? all.filter(x => x.month === m) : all;
  const list = own.length ? own : all.filter(x => !x.month);
  if (!list.length) return '';
  return `<section class="long"><h2>What ran</h2><p class="sub">${list.length} placements${p.view === 'month' && !own.length ? ` recorded across Q${quarterOf(p.key)}` : ''}, from the campaign reports.</p><div class="scroll"><table>
    <thead><tr><th>Media</th><th>Execution</th><th class="hide-s">Format</th><th class="hide-s">Ran</th><th>Artwork</th></tr></thead>
    <tbody>${list.map(x => `<tr><td>${esc(x.media)}</td><td>${esc(x.execution)}</td><td class="hide-s">${esc(x.format)}</td><td class="hide-s">${esc(x.schedule)}</td><td>${esc(x.ref)}</td></tr>`).join('')}</tbody></table></div></section>`;
}

function financialYear() {
  const y = +p.key.slice(0, 4), start = p.view === 'quarter' && +p.key.slice(5, 7) >= 10 ? y : y - 1, name = s => `${s}/${String(s + 1).slice(2)}`;
  const fy = name(start), at = (f, l, k) => data.annual.find(a => a.fy === f && a.line === l && a.kind === k)?.value;
  const lines = [...new Set(data.annual.filter(a => a.section === 'budget' && a.fy === fy).map(a => a.line))];
  if (!lines.length) return '';
  const tot = k => lines.reduce((n, l) => n + (at(fy, l, k) ?? 0), 0), has = lines.some(l => at(fy, l, 'actual') != null);
  const row = (l, b, a, c = '') => `<tr class="${c}"><th scope="row">${esc(l)}</th><td class="n">${gbp(b)}</td>${has ? `<td class="n">${gbp(a)}</td><td class="n">${gbp(Math.abs(b - a))} ${a > b ? 'over' : 'under'}</td>` : ''}</tr>`;
  const next = addMonths(`${start}-10-01`, 0).slice(0, 4);
  return `<section><h2>Budget, financial year ${fy}</h2><p class="sub">October ${next} to September ${start + 1}. ${has ? 'Actuals are as stated in the Annual Review, drawn up in September 2026.' : 'Proposed in the Annual Review.'}${M.mediaPlan()?.fy === fy ? ' <a href="#budget">Advertising against its budget so far</a>.' : ''}</p><table>
    <thead><tr><th>Line</th><th class="n">${has ? 'Budget' : 'Proposed'}</th>${has ? '<th class="n">Actual</th><th class="n">Difference</th>' : ''}</tr></thead>
    <tbody>${lines.map(l => row(l, at(fy, l, 'budget'), at(fy, l, 'actual'))).join('')}</tbody><tfoot>${row('Total', tot('budget'), tot('actual'))}</tfoot></table></section>`;
}

function notes() {
  const out = [], seen = new Set(), compared = [p, lastYear(p), ...p.view === 'quarter' ? [shift(p, -1)] : []];
  for (const x of compared) for (const k of isYear() ? [] : ['sessions', 'media_spend']) {
    const g = M.get(x, k);
    if (g.status === 'missing' && g.note && !seen.has(x.key)) { seen.add(x.key); out.push(`${METRICS[k].name}, ${label(x)}: ${g.note}. This is left blank and kept out of comparisons.`); }
  }
  for (const x of compared) {
    const t = M.reportedAs(x);
    if (t != null) out.push(`${label(x)} applications: the quarterly report at the time said ${num(t)}. The count here is ${num(M.get(x, 'applications').value)}.`);
  }
  if (Object.keys(METRICS).some(k => M.sinceStart(p, k))) out.push('Factory started working with Jersey Mutual in January 2021. The average since then covers every complete period before this one. Figures that start later say so, and need a year behind them before an average is shown.');
  if (isYear()) {
    out.push('A finished year is totalled only when all 12 months are held, and shows n/a otherwise. The current year is the total so far, and its changes compare finished months with the same months of last year.');
    if (p.key < '2025') out.push("Digital enquiries are the forms sent through Typeform from May 2023. Before that they are the figures in Factory's monthly reports. Most of those months counted only enquiries that led to a quote, so years marked 'at least' are likely to have been higher, and no percentage change is given against them.");
  }
  const src = M.get(p, 'applications').source;
  if (src) out.push(`Applications: ${src}.`);
  const a = M.get(p, 'ad_spend').source; if (a) out.push(`Google Ads: ${a}.`);
  out.push('Typeform is the source of truth for applications, contact forms and callbacks. Test entries are removed.');
  if (data.siteForms?.length) out.push(`The website's own forms are added to Typeform's counts from ${monthName(data.siteForms[0].month)}. No entry is in both. Callback requests made on Meta's own form are not included.`);
  if (p.view === 'quarter' && p.key < '2024-10-01') out.push('The online form started in May 2023. Quarterly reports up to Q3 2023 counted every quote Jersey Mutual issued as an application, so those figures are shown here as quotes issued.');
  if (months(p).at(-1) >= NEW_SYSTEM && (isYear() && p.key < NEW_SYSTEM || lastYear(p).key < NEW_SYSTEM || M.sinceStart(p, 'quotes_issued')?.from.key < NEW_SYSTEM) && (isYear() || M.get(p, 'quotes_issued').value != null)) out.push('Jersey Mutual moved to a new system in March 2024. Its quote figures before then come from a log kept by hand, so compare across that change with care.');
  out.push(...M.notesFor(p, [...SALES, ...ROUTES]));
  for (const s of data.syncs.filter(s => s.source !== 'Old dashboard')) out.push(s.ok ? `${s.source} last updated ${new Date(s.ran_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Jersey' })}.` : `${s.source} could not be updated on the last attempt, so its recent months may be missing.`);
  return `<div class="notes"><h2>About these figures</h2><ul>${out.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
}

// How each measure has moved since Factory started: whole years at either end, then year by year.
const YEARLY = ['quotes_issued', 'quotes_secured', 'strike_rate', 'applications', 'sessions', 'conversion', 'ad_clicks', 'cpc'];
function yearChart(k) {
  const now = +M.thisMonth.slice(0, 4), rated = k in WEIGHTED || k === 'conversion' || k === 'cpc';
  const pts = M.yearly(k).map(y => ({ label: String(y.year), title: String(y.year), on: y.year === now,
    a: { value: y.value, f: METRICS[k].f, name: METRICS[k].name, status: y.value == null ? 'missing' : y.months < 12 ? 'partial' : 'ok', note: y.value == null ? null : `${y.months} of 12 months` } }));
  if (pts.every(q => q.a.value == null)) return '';
  return `<section><h2>${METRICS[k].name}</h2><p class="sub">${rated ? 'For each year as a whole.' : 'Average month in each year.'}</p>${bars(`year-${k}`, pts, METRICS[k].f)}${pts.some(q => q.a.status === 'partial') ? '<p class="after">Dashed bars cover only part of the year.</p>' : ''}</section>`;
}
const beforeFactory = y => y < +START.slice(0, 4) ? '<small>before Factory</small>' : '';
// Online applications have their own table above this one. Whole calendar years only. A finished year with any month missing shows n/a, never a part total.
function annualTable() {
  const rows = Object.keys(METRICS).filter(k => !ROUTES.includes(k) && k !== 'applications').map(k => [k, M.annual(k)]).filter(([, l]) => l.some(y => y.value != null));
  if (!rows.length) return '';
  const years = rows[0][1].map(y => y.year);
  let group;
  const head = k => { const g = METRICS[k].group ?? 'Marketing'; if (g === group) return ''; group = g; return `<tr class="group"><th colspan="${years.length + 1}">${g}</th></tr>`; };
  return `<section><h2>Year by year</h2><p class="sub">The total for each calendar year, or the rate for the year as a whole. YTD is the year so far. n/a means at least one month is missing.</p><div class="scroll"><table>
    <thead><tr><th>Measure</th>${years.map(y => `<th class="n">${y}${beforeFactory(y)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([k, l]) => `${head(k)}<tr><th scope="row">${METRICS[k].name}</th>${l.map(y => `<td class="n">${y.value == null ? NA : METRICS[k].f(y.value) + (y.ytd ? `<small>${ytd(y.to)}</small>` : '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}
function digitalYears() {
  const { years, same, counted } = M.digital();
  if (!years.length) return '';
  const ran = data.syncs.find(x => x.source === 'Typeform')?.ran_at, day = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/Jersey' });
  const typeform = years.filter(y => y.typeform), full = typeform.filter(y => !y.ytd && y.typeform === 12), mixed = typeform.find(y => y.typeform < y.months);
  const under = y => y.ytd ? '<small>YTD</small>' : beforeFactory(y.year), said = [];
  const first = years.find(y => y.year === +START.slice(0, 4)), last = full.at(-1);
  if (first && last && last !== first) said.push(`${last.year} had ${num(last.value)}, against ${first.min ? 'at least ' : ''}${num(first.value)} in ${first.year}, Factory's first year.`);
  if (full.length > 1) { const [x, y] = full.slice(-2), c = (y.value / x.value - 1) * 100; said.push(`${y.year} was ${moved('applications', c).toLowerCase()} on ${x.year}.`); }
  if (same) { const y = same.to.slice(0, 4); said.push(`${upTo(same.to)} ${y} had ${num(same.value)}, ${moved('applications', same.change).toLowerCase()} on ${num(same.last)} in the same months of ${y - 1}.`); }
  return `<section><h2>Digital enquiries</h2><p class="sub">Every digital enquiry on record in each calendar year, whether or not it led to a quote.</p><div class="scroll"><table>
    <thead><tr><th>Calendar year</th>${years.map(y => `<th class="n">${y.year}${under(y)}</th>`).join('')}</tr></thead>
    <tbody><tr class="sum"><th scope="row">Digital</th>${years.map(y => `<td class="n">${num(y.value)}${y.min ? AT_LEAST : ''}</td>`).join('')}</tr></tbody></table></div>
    ${said.length ? `<p class="after">${said.join(' ')}</p>` : ''}
    <p class="after">${mixed ? `Typeform counts every form sent from ${label({ view: 'month', key: addMonths(`${mixed.year}-01-01`, mixed.months - mixed.typeform) })}. Before that, figures come from Factory's monthly reports. ${counted.length ? `Those counted every enquiry in ${listed(counted.map(monthName))}. ` : ''}The other months counted only enquiries that led to a quote, so years marked “at least” are likely to have been higher.` : ''}${years.at(-1).ytd && ran ? ` ${years.at(-1).year} is the year to ${day(ran)}.` : ''}</p></section>`;
}
// The full split by route, kept for the years it was tracked.
const ROUTE_NAMES = { route_referral: 'Referral', route_digital: 'Digital', route_offline: 'Offline', route_other: 'Other' };
function routeYears() {
  const years = M.routesByYear();
  if (!years.length) return '';
  return `<section><h2>Enquiries by route, ${years[0].year} to ${years.at(-1).year}</h2><p class="sub">No longer tracked. This is the split Factory's monthly reports gave until January 2024, with each route's share of the year.</p><div class="scroll"><table>
    <thead><tr><th>Route</th>${years.map(y => `<th class="n">${y.year}${beforeFactory(y.year)}</th>`).join('')}</tr></thead>
    <tbody>${Object.entries(ROUTE_NAMES).map(([k, name]) => `<tr><th scope="row">${name}</th>${years.map(y => `<td class="n">${num(y.counts[k])}<small>${share(y.counts[k], y.total)}</small></td>`).join('')}</tr>`).join('')}</tbody>
    <tfoot><tr><th>All routes</th>${years.map(y => `<td class="n">${num(y.total)}</td>`).join('')}</tr></tfoot></table></div>
    <p class="after">These are enquiries that led to a quote, so Digital here is lower than the Typeform count for the same months of 2023. The December 2023 report also listed 45 online forms as digital. None became a quote that month, so they are counted under Digital enquiries and not here.</p></section>`;
}
function since() {
  const span12 = g => `${monthLabel(g.from)} to ${monthLabel(g.to)}`, rows = Object.keys(METRICS).filter(k => !ROUTES.includes(k)).map(k => [k, M.growth(k)]).filter(([, g]) => g?.change != null);
  const old = data.annual.filter(a => a.section === 'old_form');
  const waiting = Object.keys(METRICS).filter(k => !ROUTES.includes(k) && !rows.some(r => r[0] === k) && M.yearly(k).some(y => y.months)).map(k => METRICS[k].name.toLowerCase());
  return `<h1>Since January 2021</h1><p class="lede">How each measure has moved since Factory started working with Jersey Mutual.</p>
    <section><h2>First 12 months against the latest 12</h2><p class="sub">Each side is 12 months in a row with complete figures, so the time of year does not affect the comparison. Measures start when records do. 2020 is the year before Factory started, where Jersey Mutual kept a record.</p><div class="scroll"><table>
    <thead><tr><th>Measure</th><th class="n">2020, before Factory</th><th class="n">First 12 months</th><th class="n">Latest 12 months</th><th class="n">Latest on first</th><th class="n">Latest on 2020</th></tr></thead>
    <tbody>${rows.map(([k, g]) => `<tr><th scope="row">${METRICS[k].name}</th><td class="n">${g.before == null ? '–' : METRICS[k].f(g.before)}</td><td class="n">${METRICS[k].f(g.first.value)}<small>${span12(g.first)}</small></td><td class="n">${METRICS[k].f(g.last.value)}<small>${span12(g.last)}</small></td><td class="n"><b class="${tone(k, g.change)}">${moved(k, g.change)}</b></td><td class="n">${g.onBefore == null ? '–' : `<b class="${tone(k, g.onBefore)}">${moved(k, g.onBefore)}</b>`}</td></tr>`).join('')}</tbody></table></div>
    ${waiting.length ? `<p class="after">Not enough history yet for two separate years: ${waiting.join(', ')}.</p>` : ''}</section>
    ${digitalYears()}${annualTable()}
    <div class="two">${YEARLY.map(yearChart).join('')}</div>
    ${routeYears()}
    <div class="notes"><h2>About these figures</h2><ul>${[
      'Online applications are counted by Typeform from May 2023.' + (old.length ? ` The previous website had its own enquiry form. The monthly reports give ${old.map(a => `${num(a.value)} for ${a.line}`).join(', ')}. That was a different form with no full monthly record here, so it is not joined to the Typeform line.` : ''),
      'There were no Typeform applications in 2020, so online applications have no 2020 figure. The 2020 column holds quotes from every route and what came of them, from Jersey Mutual’s own log.',
      'Quotes issued cover every route, not just online. Jersey Mutual moved to a new system in March 2024. Earlier quote figures come from a log kept by hand, so part of any change may come from how quotes were counted.',
      'Storm Ciarán claims took up Jersey Mutual’s time in November and December 2023, so few quotes were issued. Online applications kept arriving at a normal rate in those months.',
      'Months without complete figures are left out of the yearly averages.',
    ].map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
}

// This year's advertising plan, line by line, with the two monthly digital budgets followed month by month.
function budget() {
  const b = M.mediaPlan();
  if (!b) return '<h1>Budget</h1><p class="lede">No advertising plan has been loaded yet.</p>';
  const line = name => b.lines.find(l => l.name === name), google = line('Google Ads'), social = line('Paid social & LinkedIn');
  const left = v => v < -.5 ? `${gbp(-v)} over` : gbp(v), run = x => x.from === x.to ? monthName(x.from).split(' ')[0] : addMonths(x.from, 1) === x.to ? `${shortMonth(x.from)} and ${shortMonth(x.to)}` : `${shortMonth(x.from)} to ${shortMonth(x.to)}`;
  const starts = l => l.by.find(m => m.budget != null)?.month;
  const card = (name, v, under) => `<div class="kpi"><dt>${name}</dt><dd><div class="v">${v}</div><div class="c">${under}</div></dd></div>`;
  const pace = (l, name) => !l ? '' : card(name, l.spent || l.pace ? gbp(l.spent) : '–', l.pace
    ? `${gbp(l.pace.spent)} in ${run(l.pace)}, <b>${gbp(Math.abs(l.pace.budget - l.pace.spent))} ${l.pace.spent > l.pace.budget ? 'over' : 'under'}</b> ${gbp(l.monthly)} a month` : `${gbp(l.monthly)} a month from ${monthName(starts(l)).split(' ')[0]}`);
  const chart = (l, id, title, sub, after = '') => {
    if (!l) return '';
    const pts = l.by.map(m => ({ label: shortMonth(m.month), title: monthName(m.month), a: { value: m.value, f: gbp, name: 'Spent', status: m.month === M.thisMonth && !m.invoiced ? 'progress' : 'ok', note: m.month > M.thisMonth ? 'not started' : 'none' }, b: { value: m.budget, f: gbp, name: 'Budget', note: 'none' } }));
    return `<section><h2>${title}</h2><p class="sub">${sub}</p>
      <div class="legend"><span><i style="background:var(--prior)"></i>Budget</span><span><i style="background:var(--accent)"></i>Spent</span></div>${bars(id, pts, gbp)}${after}</section>`;
  };
  // Campaigns set up within the monthly budget. One that is switched off is waiting, not underspending.
  const campaigns = data.annual.filter(a => a.section === 'campaigns' && a.fy === b.fy).sort((x, y) => (x.kind === 'not_started') - (y.kind === 'not_started'));
  const list = campaigns.length ? `<table><thead><tr><th>Campaign</th><th class="n">Budget</th><th class="n">Status</th></tr></thead><tbody>${campaigns.map(c => `<tr><th scope="row">${esc(c.line)}</th><td class="n">${gbp(c.value)}</td><td class="n">${c.kind === 'not_started' ? 'Not started' : 'Switched on'}</td></tr>`).join('')}</tbody></table>` : '';
  const unused = social ? social.plan - social.monthly * social.by.filter(m => m.budget != null).length : 0;
  const so = b.months.filter(m => m <= M.thisMonth), val = (k, m) => M.get({ view: 'month', key: m }, k).value;
  const each = (l, k, m) => { const v = l?.by.find(x => x.month === m).value, c = val(k, m); return `<td class="n">${v == null ? '–' : gbp(v)}</td><td class="n">${c == null ? '–' : num(c)}</td><td class="n">${v && c ? gbp2(v / c) : '–'}</td>`; };
  const rows = [...b.lines].sort((x, y) => (x.name === 'Contingency') - (y.name === 'Contingency') || y.plan - x.plan || y.last - x.last);
  return `<h1>Advertising budget ${b.fy}</h1><p class="lede">${gbp(b.spent)} of the ${gbp(b.plan)} advertising plan has been spent since October ${b.fy.slice(0, 4)}, leaving ${gbp(b.left)}.</p>
    <dl class="kpis four">${card('Plan for the year', gbp(b.plan), `October ${b.fy.slice(0, 4)} to September ${+b.fy.slice(0, 4) + 1}`)}${card('Spent so far', gbp(b.spent), `${(b.spent / b.plan * 100).toFixed(0)}% of the plan`)}${pace(google, 'Google Ads')}${pace(social, 'Meta and LinkedIn')}</dl>
    <div class="two">${chart(google, 'b-google', 'Google Ads by month', google ? `${gbp(google.plan)} for the year, spread evenly at ${gbp(google.monthly)} a month.` : '')}
    ${chart(social, 'b-social', 'Meta and LinkedIn by month', social ? `${gbp(social.monthly)} a month from ${monthName(starts(social))}.${unused > .5 ? ` That uses ${gbp(social.plan - unused)} of the ${gbp(social.plan)} planned and leaves ${gbp(unused)} from the months before it started.` : ''}` : '', list)}</div>
    <section><h2>What the digital budget bought</h2><p class="sub">Clicks and cost per click for each platform, beside all online applications in the month.</p><div class="scroll"><table>
      <thead><tr><th>Month</th><th class="n">Google Ads spent</th><th class="n">Clicks</th><th class="n">Per click</th><th class="n">Meta and LinkedIn spent</th><th class="n">Meta link clicks</th><th class="n">Per click</th><th class="n">Online applications</th></tr></thead>
      <tbody>${so.map(m => `<tr><th scope="row">${monthName(m)}${m === M.thisMonth ? '<small>so far</small>' : ''}</th>${each(google, 'ad_clicks', m)}${each(social, 'meta_clicks', m)}<td class="n">${val('applications', m) == null ? '–' : num(val('applications', m))}</td></tr>`).join('')}</tbody></table></div></section>
    <section><h2>Every line of the plan</h2><p class="sub">Net of GST. The bar shows how much of each line has been used.</p><div class="scroll"><table>
      <thead><tr><th>Line</th><th class="meter hide-s"><span hidden>Used</span></th><th class="n hide-s">Spent in ${b.lastFy}</th><th class="n">Plan</th><th class="n">Spent</th><th class="n">Left</th></tr></thead>
      <tbody>${rows.map(l => `<tr><th scope="row">${esc(l.name)}</th><td class="meter hide-s">${l.spent ? `<i style="width:${Math.min(100, l.plan ? l.spent / l.plan * 100 : 100).toFixed(1)}%"></i>` : ''}</td><td class="n hide-s">${l.last ? gbp(l.last) : '–'}</td><td class="n">${l.plan ? gbp(l.plan) : 'None'}</td><td class="n">${l.spent ? gbp(l.spent) : '–'}</td><td class="n">${l.plan || l.spent ? left(l.left) : '–'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th>Total</th><td class="hide-s"></td><td class="n hide-s">${gbp(b.lines.reduce((n, l) => n + l.last, 0))}</td><td class="n">${gbp(b.plan)}</td><td class="n">${gbp(b.spent)}</td><td class="n">${left(b.left)}</td></tr></tfoot></table></div></section>
    ${b.other.length ? `<section><h2>Invoiced outside this plan</h2><p class="sub">On the same invoices, but community, sponsorship or company costs, so not counted above.</p><table><tbody>${b.other.map(o => `<tr><th scope="row">${esc(o.name)}</th><td class="n">${gbp(o.amount)}</td></tr>`).join('')}</tbody><tfoot><tr><th>Total</th><td class="n">${gbp(b.other.reduce((n, o) => n + o.amount, 0))}</td></tr></tfoot></table></section>` : ''}
    <div class="notes"><h2>About these figures</h2><ul>${[
      `The plan is the suggested ${b.fy} advertising plan, before GST.`,
      b.invoiced.length ? `Invoices are loaded for ${monthRange(b.invoiced)}. Until a month is invoiced, Google Ads and Meta use what the platform itself charged. Other lines show nothing until they are invoiced.` : 'No invoices are loaded for this year yet.',
      'Only lines with a monthly amount are followed month by month. The rest are booked in blocks, so they are set against the whole year.',
      ...social ? ['Meta and LinkedIn share one line in the plan.'] : [],
    ].map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
}

const hash = x => `${x.view}/${x.key.slice(0, x.view === 'year' ? 4 : 7)}`;
// The pages that cover no single period, by their hash.
const PAGES = { 'since-2021': ['Since January 2021', since], budget: ['Advertising budget', budget] };
let overview = null;
function render() {
  document.querySelector('.pick').hidden = !!overview;
  document.querySelectorAll('[data-page]').forEach(b => b.setAttribute('aria-pressed', b.dataset.page === overview));
  if (overview) {
    document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', false));
    document.title = `${PAGES[overview][0]} · Jersey Mutual marketing report`;
    history.replaceState(null, '', `#${overview}`);
    $('#app').innerHTML = PAGES[overview][1]();
    return;
  }
  const list = M.periods(p.view), i = list.findIndex(x => x.key === p.key);
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === p.view));
  $('#period').innerHTML = [...list].reverse().map(x => `<option value="${x.key}" ${x.key === p.key ? 'selected' : ''}>${label(x)}${running(x) ? ' (so far)' : ''}</option>`).join('');
  $('#prev').disabled = i <= 0; $('#next').disabled = i >= list.length - 1;
  document.title = `${label(p)} · Jersey Mutual marketing report`;
  history.replaceState(null, '', `#${hash(p)}`);
  // Before 2021 only Jersey Mutual's own figures exist.
  const marketing = !MARKETING.some(k => M.get(p, k).value != null) ? '' : `<dl class="kpis">${KPIS.map(kpi).join('')}</dl>
    <div class="two">${trend('applications', nameOf('applications'), isYear() && p.key < '2023' ? 'Enquiries through the website, Google and social media.' : 'Completed application forms.')}${isYear() ? everyYear('applications', 'Digital enquiries each year', 'Total for each calendar year. Years before 2024 are a minimum.') : p.view === 'quarter' ? sameQuarter() : trend('conversion', 'Applications per 100 sessions', 'How often a visit ends in an application.')}
    ${trend('sessions', 'Website sessions', 'Visits recorded by Google Analytics.')}${trend('ad_spend', 'Google Ads spend', 'What Google charged, before any mark-up or tax.')}</div>
    ${table(MARKETING, 'The figures', isYear() ? `Change compares ${running(p) ? 'finished months with the same months of last year' : 'whole years with complete data'}.` : 'Change is shown only between finished periods with complete data.')}${siteForms()}<div class="two">${channels()}${spend()}</div>`;
  $('#app').innerHTML = `<h1>${label(p)}${isYear() && running(p) ? ' to date' : ''}</h1><p class="lede">${esc(lede())}</p>${marketing}${routes()}${sales()}${placements()}${p.view === 'month' ? '' : financialYear()}${notes()}`;
}

function csv() {
  const rows = [['Period', ...Object.values(METRICS).map(m => m.name)]];
  for (const x of M.periods(p.view)) rows.push([label(x) + (running(x) ? ' (so far)' : ''), ...Object.keys(METRICS).map(k => { const v = M.get(x, k).value; return v == null ? '' : +v.toFixed(2); })]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.join(',')).join('\r\n')], { type: 'text/csv' }));
  a.download = `jersey-mutual-${p.view === 'month' ? 'monthly' : `${p.view}ly`}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function tip(e) {
  document.querySelector('.tip')?.remove();
  const r = e.target.closest?.('.hit'); if (!r || e.type === 'pointerout' || e.type === 'focusout') return;
  const box = r.closest('.chart'), b = box.getBoundingClientRect(), h = r.getBoundingClientRect(), t = document.createElement('div');
  const [head, ...rest] = tipLines(charts[r.dataset.chart][r.dataset.i]);
  t.className = 'tip'; t.innerHTML = `<b>${esc(head)}</b>${rest.map(esc).join('<br>')}`; box.append(t);
  const half = t.offsetWidth / 2;
  t.style.left = Math.max(half, Math.min(b.width - half, h.left - b.left + h.width / 2)) + 'px'; t.style.top = h.top - b.top + 4 + 'px';
}
for (const ev of ['pointerover', 'pointerout', 'focusin', 'focusout']) $('#app').addEventListener(ev, tip);

document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
  if (overview) { overview = null; if (b.dataset.view === p.view) return render(); }
  if (b.dataset.view === p.view) return;
  // Stay near the period being read; fall back to the latest finished one.
  const view = b.dataset.view, inside = M.periods(view).filter(x => months(p).includes(x.key)), done = inside.filter(x => !running(x));
  p = M.periods(view).find(x => x.key === startOf(view, p.key) && view !== 'month' && months(x).length > months(p).length) ?? done.at(-1) ?? inside.at(-1) ?? M.latest(view); render();
});
document.querySelectorAll('[data-page]').forEach(b => b.onclick = () => { overview = b.dataset.page; render(); scrollTo(0, 0); });
$('#period').onchange = e => { p = { view: p.view, key: e.target.value }; render(); };
const step = n => { const l = M.periods(p.view), x = l[l.findIndex(q => q.key === p.key) + n]; if (x) { p = x; render(); } };
$('#prev').onclick = () => step(-1); $('#next').onclick = () => step(1);
$('#print').onclick = () => print(); $('#csv').onclick = csv;

function fromHash() {
  overview = Object.keys(PAGES).find(k => location.hash === `#${k}`) ?? (/^#since/.test(location.hash) ? 'since-2021' : null);
  const [, view, ym] = /^#(month|quarter|year)\/(\d{4}(?:-\d{2})?)$/.exec(location.hash) ?? [];
  return M.periods(view ?? 'month').find(x => x.key === `${ym}-01-01`.slice(0, 10)) ?? M.latest(view ?? 'month');
}
addEventListener('hashchange', () => { if (M) { p = fromHash(); if (p) render(); } });

try {
  const r = await fetch('/api/data');
  if (r.status === 401) location.href = '/login';
  else if (!r.ok) throw new Error(r.status);
  else {
    data = await r.json();
    M = model(data, new Date().toISOString().slice(0, 10));
    p = fromHash();
    if (p) render(); else $('#app').innerHTML = '<p class="msg">No figures have been loaded yet.</p>';
  }
} catch (e) {
  console.error(e);
  $('#app').innerHTML = '<p class="msg">The report could not be loaded. Refresh the page to try again.</p>';
}
