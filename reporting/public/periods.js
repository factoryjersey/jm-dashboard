// Period arithmetic for the report. A period is { view: 'month' | 'quarter' | 'year', key: 'YYYY-MM-01' }
// where key is its first month. Shared by the page and the tests.
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const addMonths = (key, n) => {
  const i = +key.slice(0, 4) * 12 + +key.slice(5, 7) - 1 + n;
  return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}-01`;
};
export const span = view => ({ month: 1, quarter: 3, year: 12 })[view];
export const startOf = (view, key) => addMonths(key, -((+key.slice(5, 7) - 1) % span(view)));
export const quarterOf = key => Math.ceil(+key.slice(5, 7) / 3);
export const months = p => Array.from({ length: span(p.view) }, (_, i) => addMonths(p.key, i));
export const shift = (p, n) => ({ view: p.view, key: addMonths(p.key, n * span(p.view)) });
export const lastYear = p => ({ view: p.view, key: addMonths(p.key, -12) });
export const shortMonth = key => SHORT[+key.slice(5, 7) - 1];
export const listed = l => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;
export const label = (p, long = true) => {
  const y = p.key.slice(0, 4);
  if (p.view === 'year') return y;
  if (p.view === 'quarter') return `Q${quarterOf(p.key)} ${y}`;
  return long ? `${LONG[+p.key.slice(5, 7) - 1]} ${y}` : `${shortMonth(p.key)} ${y}`;
};

// A form with no responses in a month had 0 enquiries; it is not missing data.
export function fillZeros(counts, until) {
  const out = {}, first = Object.keys(counts).sort()[0];
  for (let k = first; k && k <= until; k = addMonths(k, 1)) out[k] = counts[k] ?? 0;
  return out;
}

// A month's total stands even if Typeform later holds fewer entries, because old ones are deleted for privacy.
export function keepHighest(held, counted) {
  const out = { ...counted };
  for (const [k, v] of Object.entries(held)) out[k] = Math.max(v, counted[k] ?? 0);
  return out;
}

export const RATIOS = {
  conversion: { top: 'applications', bottom: 'sessions', scale: 100 },
  cpc: { top: 'ad_spend', bottom: 'ad_clicks', scale: 1 },
};

// Rates reported month by month. A quarter's rate is weighted by the volume behind each month.
export const WEIGHTED = { retention: 'renewals_invited', strike_rate: 'quotes_issued', index_linking: 'quotes_issued' };
// Readings at the start of a month. A quarter shows its latest one, never a sum.
export const READINGS = ['policy_count', 'total_sums_insured', 'gwp'];
// Can be negative, so a change is an amount, not a percentage.
const NET = ['net_policies', 'net_premium'];
// Jersey Mutual's own sales figures arrive in batches, so an incomplete quarter is shown
// with the months it covers instead of being left blank.
export const SALES = ['premium_invited', 'renewals_invited', 'renewals_secured', 'retention', 'premium_lost', 'policies_lost',
  'quotes_issued', 'quotes_secured', 'strike_rate', 'buildings_insured', 'contents_insured', 'other_insured', 'new_premium',
  'enquiries', 'quoted_sum_insured', 'quoted_premium', 'quotes_buildings', 'index_linking', ...NET, ...READINGS];
// How enquiries came in, as split in Factory's monthly campaign reports up to January 2024.
export const ROUTES = ['route_total', 'route_referral', 'route_digital', 'route_offline', 'route_other'];
// Factory started working with Jersey Mutual in January 2021.
export const START = '2021-01-01';
const BEFORE = addMonths(START, -12); // the year before, as a baseline
// A period is offered once either of these is held for it.
const ANCHORS = ['applications', 'quotes_issued'];
// Invoiced alongside advertising, but paid for from other budgets.
export const OUTSIDE_PLAN = ['CSR activity', 'Company notices'];
// Where a platform's own figure stands in until a month is invoiced.
const CHARGED = { 'Google Ads': 'ad_spend', 'Paid social & LinkedIn': 'meta_spend' };
export const isDifference = metric => metric in WEIGHTED || NET.includes(metric);

// Jersey Mutual's financial year starts in October, so its quarter numbers run one ahead.
export const jmQuarter = key => {
  const q = quarterOf(key), y = +key.slice(0, 4), start = q === 4 ? y : y - 1;
  return `Q${q % 4 + 1} ${start}/${String(start + 1).slice(2)}`;
};

// The website's monthly counts as one row per form and ad. Each month's split must add up to its own total.
// Only these kinds are enquiries. Others, such as members going paperless, are listed by form and join no total.
const SITE_METRICS = ['applications', 'contacts', 'callbacks'];
export function siteRows(list) {
  const out = [];
  for (const m of list) {
    for (const k of ['completed', 'unfinished'])
      if (m.byAd.reduce((n, a) => n + a[k], 0) !== m[k]) throw new Error(`${m.month} ${m.form}: the split does not add up to ${m[k]} ${k}`);
    for (const a of m.byAd) if (a.completed || a.unfinished)
      out.push({ month: `${m.month}-01`, metric: m.form, form_id: a.formId, name: m.byForm.find(f => f.id === a.formId)?.name ?? a.formId, source: a.source, campaign: a.campaign, ad: a.ad, completed: a.completed, unfinished: a.unfinished });
  }
  return out;
}
const sources = list => [...new Set(list.filter(Boolean).flatMap(s => s.split(', ')))].join(', ');

export function model(data, now) {
  const thisMonth = now.slice(0, 7) + '-01';
  const cell = new Map(data.metrics.map(m => [`${m.month}|${m.metric}`, m]));
  for (const s of data.spend) {
    const k = `${s.month}|media_spend`, c = cell.get(k);
    cell.set(k, { month: s.month, metric: 'media_spend', value: (c?.value ?? 0) + s.amount, source: 'Factory media invoices' });
  }
  // Forms sent through the website itself add to Typeform's count.
  const site = data.siteForms ?? [];
  for (const s of site) if (s.completed && SITE_METRICS.includes(s.metric)) {
    const k = `${s.month}|${s.metric}`, c = cell.get(k);
    cell.set(k, { month: s.month, metric: s.metric, value: (c?.value ?? 0) + s.completed, source: sources([c?.source, 'Website forms']), note: c?.note });
  }
  // Once Typeform has closed, a month the website covered with no entries is a zero, not a gap.
  if (site.length) for (const metric of SITE_METRICS) for (let k = site[0].month; k <= site.at(-1).month; k = addMonths(k, 1))
    if (!cell.has(`${k}|${metric}`)) cell.set(`${k}|${metric}`, { month: k, metric, value: 0, source: 'Website forms' });
  const published = new Map(data.published.map(p => [`${p.year}|${p.quarter}|${p.metric}`, p]));
  // Quarterly reports from before the online form counted every quote as an application. Those
  // figures are held as quotes issued, so they are never shown as online applications.
  const formStart = data.metrics.filter(m => m.metric === 'applications' && m.value != null).map(m => m.month).sort()[0];
  const publishedFor = (p, metric) => metric === 'applications' && !(p.key >= formStart) ? undefined : published.get(`${p.key.slice(0, 4)}|${quarterOf(p.key)}|${metric}`);

  // status: 'ok' | 'progress' (period still running, value is to date) | 'partial' (some
  // months of a finished quarter, named in note) | 'missing'
  function get(p, metric) {
    if (p.view === 'year') return year(p, metric);
    const r = RATIOS[metric];
    if (r) {
      const a = get(p, r.top), b = get(p, r.bottom);
      if (a.value == null || !b.value) return { value: null, status: 'missing', note: a.note ?? b.note };
      return { value: a.value / b.value * r.scale, status: a.status === 'ok' && b.status === 'ok' ? 'ok' : 'progress' };
    }
    const ms = months(p), by = WEIGHTED[metric];
    const cells = ms.map(m => cell.get(`${m}|${metric}`)).map((c, i) => !by || cell.get(`${ms[i]}|${by}`)?.value ? c : undefined);
    const have = cells.filter(c => c?.value != null);
    if (READINGS.includes(metric)) return have.length ? { value: have.at(-1).value, status: 'ok', source: have.at(-1).source, note: have.at(-1).note } : { value: null, status: 'missing' };
    const weight = c => by ? cell.get(`${c.month}|${by}`).value : 1;
    const sum = have.reduce((n, c) => n + c.value * weight(c), 0) / (by ? have.reduce((n, c) => n + weight(c), 0) : 1);
    const source = sources(have.map(c => c.source));
    const running = ms.includes(thisMonth);
    if (have.length === ms.length) return { value: sum, status: running ? 'progress' : 'ok', source };
    // The current quarter shows its total so far, but only if no finished month is missing.
    if (running && have.length && ms.every((m, i) => m >= thisMonth || cells[i]?.value != null)) return { value: sum, status: 'progress', source };
    // Whole-quarter figures stand in only where the months behind them are not held.
    const q = p.view === 'quarter' ? publishedFor(p, metric) : null;
    if (q) return { value: q.value, status: 'ok', source: q.source };
    if (have.length && (SALES.includes(metric) || ROUTES.includes(metric))) return { value: sum, status: 'partial', source, note: `${have.map(c => shortMonth(c.month)).join(' and ')} only` };
    const note = cells.find(c => c?.note)?.note;
    return { value: null, status: 'missing', note: note ?? (have.length ? `${have.length} of ${ms.length} months recorded` : null) };
  }

  // One month inside a year view. Digital is one measure, of enquiries received: Typeform from when it started, and
  // before that the figure in Factory's monthly report. `min` marks a month whose report counted only the enquiries
  // that led to a quote, so the true figure is that or higher.
  function inYear(key, metric) {
    const c = metric === 'applications' && cell.get(`${key}|applications`)?.value == null ? cell.get(`${key}|digital_enquiries`) : null;
    return c?.value != null ? { value: c.value, status: 'ok', source: c.source, min: /^Minimum/.test(c.note ?? '') } : get({ view: 'month', key }, metric);
  }
  const has = (key, metric) => ['ok', 'progress'].includes(inYear(key, metric).status);

  // A calendar year. A finished one needs all 12 months. The running one is to date ('progress'), up to `to`, the
  // last month held, and needs every month before that.
  function year(p, metric) {
    const running = p.key.slice(0, 4) === thisMonth.slice(0, 4), ms = months(p).filter(m => m <= thisMonth), have = ms.filter(m => has(m, metric)), to = have.at(-1);
    if (!have.length) return { value: null, status: 'missing' };
    const source = sources(have.map(m => inYear(m, metric).source));
    if (READINGS.includes(metric)) return { value: together([to], metric), status: 'ok', source, note: `At the start of ${label({ view: 'month', key: to }).split(' ')[0]}`, to };
    if (have.length === ms.length || running && have.length === ms.indexOf(to) + 1) return { value: together(have, metric), status: running ? 'progress' : 'ok', source, to, min: have.some(m => inYear(m, metric).min) };
    const gone = ms.filter(m => m < thisMonth && !have.includes(m));
    return { value: null, status: 'missing', note: gone.length > 6 ? `${have.length} of ${ms.filter(m => m < thisMonth).length} months recorded` : `Missing ${listed(gone.map(shortMonth))}` };
  }

  // The running year's finished months against the same months a year earlier. Null if either side has a gap.
  function toDate(p, metric) {
    const g = get(p, metric);
    if (p.view !== 'year' || g.status !== 'progress') return null;
    const now = months(p).filter(m => m <= g.to && m < thisMonth), before = now.map(m => addMonths(m, -12));
    if (!now.length || !before.every(m => has(m, metric))) return null;
    const value = together(now, metric), last = together(before, metric);
    return { to: now.at(-1), value, last, change: gap(value, last, metric) };
  }

  // Change between two finished periods: a percentage, or the difference for rates and net figures. The running
  // year compares its finished months with the same months of the year before.
  function change(p, base, metric) {
    if (p.view === 'year' && READINGS.includes(metric)) return null;
    if (p.view === 'year' && base.key === addMonths(p.key, -12)) { const t = toDate(p, metric); if (t) return t.change; }
    const a = get(p, metric), b = get(base, metric);
    if (a.min || b.min) return null; // a minimum cannot be set against another figure
    return a.status === 'ok' && b.status === 'ok' ? gap(a.value, b.value, metric) : null;
  }
  const gap = (a, b, metric) => isDifference(metric) ? a - b : b ? (a / b - 1) * 100 : null;

  // Several months taken together: a total for counts, a rate for ratios and weighted rates, the
  // latest reading for readings. `list` holds only months with a complete figure.
  function together(list, metric) {
    const v = (key, k) => inYear(key, k).value, sum = k => list.reduce((n, key) => n + v(key, k), 0);
    const r = RATIOS[metric], by = WEIGHTED[metric];
    if (READINGS.includes(metric)) return v(list.at(-1), metric);
    if (r) return sum(r.top) / sum(r.bottom) * r.scale;
    return by ? list.reduce((n, key) => n + v(key, metric) * v(key, by), 0) / sum(by) : sum(metric);
  }
  const isRate = metric => metric in RATIOS || metric in WEIGHTED || READINGS.includes(metric);
  const held = (metric, from, to) => {
    const out = [];
    for (let key = from; key <= to; key = addMonths(key, 1)) if (get({ view: 'month', key }, metric).status === 'ok') out.push(key);
    return out;
  };

  // Against the average of every complete period since Factory began, up to the one before this.
  // It needs a year of them, or two whole years, so a short run is never called an average.
  function sinceStart(p, metric) {
    const a = get(p, metric), n = span(p.view), past = [];
    for (let key = START; key < p.key; key = addMonths(key, n)) { const x = { view: p.view, key }; if (get(x, metric).status === 'ok') past.push(x); }
    if (a.status !== 'ok' || past.length < Math.max(2, 12 / n) || p.view === 'year' && READINGS.includes(metric)) return null;
    if (a.min || past.some(x => get(x, metric).min)) return null;
    const mean = past.reduce((t, x) => t + get(x, metric).value, 0) / past.length;
    const average = isRate(metric) && !READINGS.includes(metric) ? together(past.flatMap(months), metric) : mean;
    return { change: gap(a.value, average, metric), average, periods: past.length, from: past[0] };
  }

  // The whole year before Factory began, only where all 12 months are held.
  function yearBefore(metric) {
    const list = held(metric, BEFORE, addMonths(START, -1));
    return list.length === 12 ? together(list, metric) : null;
  }

  // The first 12 months in a row with complete figures since the start, against the latest 12.
  // Whole years on both sides, so the season does not matter.
  function growth(metric) {
    const list = held(metric, START, thisMonth), runs = list.filter((m, i) => list[i + 11] === addMonths(m, 11));
    if (!runs.length) return null;
    const [first, last] = [runs[0], runs.at(-1)].map(from => ({ from, to: addMonths(from, 11), value: together(Array.from({ length: 12 }, (_, i) => addMonths(from, i)), metric) }));
    const before = yearBefore(metric);
    return last.from > first.to ? { before, first, last, change: gap(last.value, first.value, metric), onBefore: before == null ? null : gap(last.value, before, metric) } : null;
  }

  // Each calendar year since the start, after the year before it where that is held whole: the average month for counts, the year's rate for rates.
  function yearly(metric) {
    const out = [], before = yearBefore(metric);
    if (before != null) out.push({ year: +BEFORE.slice(0, 4), months: 12, value: isRate(metric) ? before : before / 12 });
    for (let y = +START.slice(0, 4); y <= +thisMonth.slice(0, 4); y++) {
      const list = held(metric, `${y}-01-01`, `${y}-12-01`), v = list.length ? together(list, metric) : null;
      out.push({ year: y, months: list.length, value: v == null ? null : isRate(metric) ? v : v / list.length });
    }
    return out;
  }

  const years = () => Array.from({ length: +thisMonth.slice(0, 4) - +BEFORE.slice(0, 4) + 1 }, (_, i) => ({ view: 'year', key: `${+BEFORE.slice(0, 4) + i}-01-01` }));
  // Each calendar year's figure, from the year before Factory. Readings have no yearly total.
  const annual = metric => years().map(p => {
    const g = READINGS.includes(metric) ? { value: null } : get(p, metric);
    return { year: +p.key.slice(0, 4), value: g.value, ytd: p.key.slice(0, 4) === thisMonth.slice(0, 4), to: g.to };
  });
  // Digital applications by calendar year, with how many of its months Typeform counted, and the year so far
  // against the same months of last year.
  function digital() {
    const list = years().map(p => ({ p, g: get(p, 'applications') })).filter(x => x.g.value != null).map(({ p, g }) => {
      const ms = months(p).filter(m => m <= g.to);
      return { year: +p.key.slice(0, 4), value: g.value, min: g.min, typeform: ms.filter(m => cell.get(`${m}|applications`)?.value != null).length, months: ms.length, ytd: g.status === 'progress' };
    });
    // The months before Typeform whose report counted every enquiry.
    const counted = data.metrics.filter(m => m.metric === 'digital_enquiries' && m.value != null && !/^Minimum/.test(m.note ?? '')).map(m => m.month).sort();
    return { years: list, counted, same: toDate(years().at(-1), 'applications') };
  }

  function periods(view) {
    const keys = data.metrics.filter(m => ANCHORS.includes(m.metric) && m.value != null).map(m => startOf(view, m.month));
    if (view === 'quarter') for (const p of data.published) keys.push(`${p.year}-${String(p.quarter * 3 - 2).padStart(2, '0')}-01`);
    return [...new Set(keys)].filter(k => k <= thisMonth).sort().map(key => ({ view, key }))
      .filter(p => ANCHORS.some(k => get(p, k).value != null));
  }
  const latest = view => periods(view).filter(p => get(p, 'applications').status === 'ok').at(-1) ?? periods(view).at(-1);

  // What a quarterly report said at the time, when the count used here is different.
  function reportedAs(p) {
    const v = p.view === 'quarter' ? publishedFor(p, 'applications')?.value : null, g = get(p, 'applications');
    return v != null && g.status === 'ok' && g.value !== v ? v : null;
  }
  const latestSales = view => {
    const m = data.metrics.filter(m => m.metric === 'quotes_issued' && m.value != null).at(-1)?.month;
    return m ? { view, key: startOf(view, m) } : null;
  };
  // Notes attached to the monthly figures behind a period.
  const notesFor = (p, metrics) => [...new Set(months(p).flatMap(m => metrics.map(k => cell.get(`${m}|${k}`)?.note)).filter(Boolean))];
  // Jersey Mutual's source breakdowns: the months inside the period added together or, failing
  // that, one longer breakdown that spans it.
  function quoteSources(p) {
    const all = data.quoteSources ?? [], ms = months(p);
    // Breakdowns can overlap, so the longest is used and any other touching the same months is left out.
    const size = s => months({ view: 'year', key: s.first_month }).filter(m => m <= s.last_month).length, used = [];
    for (const s of all.filter(s => s.first_month >= ms[0] && s.last_month <= ms.at(-1)).sort((a, b) => size(b) - size(a)))
      if (!used.some(u => u.first_month <= s.last_month && u.last_month >= s.first_month)) used.push({ first_month: s.first_month, last_month: s.last_month });
    const inside = all.filter(s => used.some(u => u.first_month === s.first_month && u.last_month === s.last_month));
    const wide = all.filter(s => s.first_month <= ms[0] && s.last_month >= ms.at(-1));
    const rows = inside.length ? inside : wide.filter(s => s.first_month === wide[0].first_month && s.last_month === wide[0].last_month);
    if (!rows.length) return null;
    const by = new Map(), covered = new Set();
    for (const r of rows) {
      const x = by.get(r.source) ?? { source: r.source, quotes: 0, taken: 0 };
      x.quotes += r.quotes; x.taken += r.taken_up ?? 0; by.set(r.source, x);
      for (let m = r.first_month; m <= r.last_month; m = addMonths(m, 1)) covered.add(m);
    }
    const list = [...covered].sort(), sum = k => [...by.values()].reduce((n, x) => n + x[k], 0);
    const issued = list.map(m => cell.get(`${m}|quotes_issued`)?.value);
    return { rows: [...by.values()].sort((a, b) => b.quotes - a.quotes || b.taken - a.taken), months: list, spans: !inside.length, quotes: sum('quotes'),
      taken: rows.every(r => r.taken_up != null) ? sum('taken') : null, issued: issued.every(v => v != null) ? issued.reduce((a, b) => a + b, 0) : null };
  }
  // Enquiries by route for each whole year the monthly reports gave a split.
  function routesByYear() {
    const out = [], routes = ROUTES.slice(1);
    for (let year = +BEFORE.slice(0, 4); year <= +thisMonth.slice(0, 4); year++) {
      const rows = Array.from({ length: 12 }, (_, i) => routes.map(r => cell.get(`${addMonths(`${year}-01-01`, i)}|${r}`)?.value));
      if (rows.some(l => l.some(v => v == null))) continue;
      const counts = Object.fromEntries(routes.map((r, i) => [r, rows.reduce((n, l) => n + l[i], 0)]));
      out.push({ year, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) });
    }
    return out;
  }
  // How many people finished each of the website's own forms in a period, and which ads led to one.
  function forms(p) {
    const rows = site.filter(s => months(p).includes(s.month)), group = (list, key) => {
      const by = new Map();
      for (const r of list) { const k = key(r), x = by.get(k) ?? { ...r, completed: 0, unfinished: 0 }; x.completed += r.completed; x.unfinished += r.unfinished; by.set(k, x); }
      return [...by.values()].map(x => ({ ...x, rate: x.completed / (x.completed + x.unfinished) * 100 })).sort((a, b) => b.completed - a.completed || b.unfinished - a.unfinished);
    };
    return { forms: group(rows, r => r.form_id), ads: group(rows.filter(r => r.source !== 'none' && SITE_METRICS.includes(r.metric)), r => `${r.source}|${r.campaign}|${r.ad}`) };
  }

  // The latest advertising plan against what has been spent. Its lines are `annual` rows in section media_plan: the
  // year's amount ('plan'), a monthly amount where there is one, and the month of the financial year it starts in.
  function mediaPlan() {
    const all = data.annual?.filter(a => a.section === 'media_plan') ?? [], fy = all.map(a => a.fy).sort().at(-1);
    if (!fy) return null;
    const start = `${fy.slice(0, 4)}-10-01`, year = Array.from({ length: 12 }, (_, i) => addMonths(start, i));
    const rows = from => data.spend.filter(s => s.month >= from && s.month < addMonths(from, 12)), now = rows(start), last = rows(addMonths(start, -12));
    const total = l => l.reduce((n, s) => n + s.amount, 0), of = (l, name) => total(l.filter(s => s.item === name));
    const at = (line, kind) => all.find(a => a.fy === fy && a.line === line && a.kind === kind)?.value ?? null;
    const inPlan = l => l.filter(s => !OUTSIDE_PLAN.includes(s.grp)).map(s => s.item);
    const lines = [...new Set([...all.filter(a => a.fy === fy && a.kind === 'plan').map(a => a.line), ...inPlan(now), ...inPlan(last)])].map(name => {
      const monthly = at(name, 'monthly'), first = at(name, 'first_month'), plan = at(name, 'plan') ?? 0;
      const by = year.map((month, i) => {
        const billed = now.filter(s => s.month === month && s.item === name), live = cell.get(`${month}|${CHARGED[name]}`)?.value;
        return { month, budget: monthly != null && first != null && i + 1 >= first ? monthly : null, value: billed.length ? total(billed) : live ?? null, invoiced: billed.length > 0 };
      });
      const spent = by.reduce((n, m) => n + (m.value ?? 0), 0), done = by.filter(m => m.budget != null && m.month < thisMonth);
      // Finished months only, so a month still running never looks underspent.
      const pace = done.length ? { from: done[0].month, to: done.at(-1).month, spent: total(done.map(m => ({ amount: m.value ?? 0 }))), budget: total(done.map(m => ({ amount: m.budget }))) } : null;
      return { name, plan, monthly, by, spent, left: plan - spent, pace, last: of(last, name) };
    });
    const other = [...new Set(now.filter(s => OUTSIDE_PLAN.includes(s.grp)).map(s => s.item))].map(name => ({ name, amount: of(now, name) }));
    const plan = lines.reduce((n, l) => n + l.plan, 0), spent = lines.reduce((n, l) => n + l.spent, 0);
    return { fy, lastFy: `${fy.slice(0, 4) - 1}/${fy.slice(2, 4)}`, months: year, lines, other, plan, spent, left: plan - spent, invoiced: [...new Set(now.map(s => s.month))].sort() };
  }

  return { get, change, mediaPlan, forms, toDate, inYear, annual, digital, routesByYear, sinceStart, growth, yearly, quoteSources, periods, latest, latestSales, notesFor, reportedAs, thisMonth };
}
