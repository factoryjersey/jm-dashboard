// Period arithmetic for the report. A period is { view: 'month' | 'quarter', key: 'YYYY-MM-01' }
// where key is its first month. Shared by the page and the tests.
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const addMonths = (key, n) => {
  const i = +key.slice(0, 4) * 12 + +key.slice(5, 7) - 1 + n;
  return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}-01`;
};
export const span = view => view === 'quarter' ? 3 : 1;
export const quarterStart = key => addMonths(key, -((+key.slice(5, 7) - 1) % 3));
export const quarterOf = key => Math.ceil(+key.slice(5, 7) / 3);
export const months = p => Array.from({ length: span(p.view) }, (_, i) => addMonths(p.key, i));
export const shift = (p, n) => ({ view: p.view, key: addMonths(p.key, n * span(p.view)) });
export const lastYear = p => ({ view: p.view, key: addMonths(p.key, -12) });
export const shortMonth = key => SHORT[+key.slice(5, 7) - 1];
export const label = (p, long = true) => {
  const y = p.key.slice(0, 4);
  if (p.view === 'quarter') return `Q${quarterOf(p.key)} ${y}`;
  return long ? `${LONG[+p.key.slice(5, 7) - 1]} ${y}` : `${shortMonth(p.key)} ${y}`;
};

// A form with no responses in a month had 0 enquiries; it is not missing data.
export function fillZeros(counts, until) {
  const out = {}, first = Object.keys(counts).sort()[0];
  for (let k = first; k && k <= until; k = addMonths(k, 1)) out[k] = counts[k] ?? 0;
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
// The monthly reports' four routes, matched to the names Jersey Mutual logs quotes under. The matches for
// referral, digital and offline reproduce the reports' own totals. Anything not listed is "other".
export const ROUTE_SOURCES = {
  referral: ['Recommendation', 'Existing member', 'Former member'],
  digital: ['JMIS website', 'Google search', 'Facebook', 'LinkedIn', 'Online ad', 'Places.je', 'Bailiwick Express'],
  offline: ['Television', 'Radio', 'Yellow Pages', 'JEP', 'Gallery', 'Homelife', 'Estate agent magazine', 'Connect'],
  other: [],
  replacement: ['Replacement policy (CoT)'],
};
// Factory started working with Jersey Mutual in January 2021.
export const START = '2021-01-01';
const BEFORE = addMonths(START, -12); // the year before, as a baseline
// A period is offered once either of these is held for it.
const ANCHORS = ['applications', 'quotes_issued'];
export const isDifference = metric => metric in WEIGHTED || NET.includes(metric);

// Jersey Mutual's financial year starts in October, so its quarter numbers run one ahead.
export const jmQuarter = key => {
  const q = quarterOf(key), y = +key.slice(0, 4), start = q === 4 ? y : y - 1;
  return `Q${q % 4 + 1} ${start}/${String(start + 1).slice(2)}`;
};

export function model(data, now) {
  const thisMonth = now.slice(0, 7) + '-01';
  const cell = new Map(data.metrics.map(m => [`${m.month}|${m.metric}`, m]));
  for (const s of data.spend) {
    const k = `${s.month}|media_spend`, c = cell.get(k);
    cell.set(k, { month: s.month, metric: 'media_spend', value: (c?.value ?? 0) + s.amount, source: 'Factory media invoices' });
  }
  const published = new Map(data.published.map(p => [`${p.year}|${p.quarter}|${p.metric}`, p]));
  // Quarterly reports from before the online form counted every quote as an application. Those
  // figures are held as quotes issued, so they are never shown as online applications.
  const formStart = data.metrics.filter(m => m.metric === 'applications' && m.value != null).map(m => m.month).sort()[0];
  const publishedFor = (p, metric) => metric === 'applications' && !(p.key >= formStart) ? undefined : published.get(`${p.key.slice(0, 4)}|${quarterOf(p.key)}|${metric}`);

  // status: 'ok' | 'progress' (period still running, value is to date) | 'partial' (some
  // months of a finished quarter, named in note) | 'missing'
  function get(p, metric) {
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
    const source = [...new Set(have.map(c => c.source))].join(', ');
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

  // Change between two finished periods: a percentage, or the difference for rates and net figures.
  function change(p, base, metric) {
    const a = get(p, metric), b = get(base, metric);
    return a.status === 'ok' && b.status === 'ok' ? gap(a.value, b.value, metric) : null;
  }
  const gap = (a, b, metric) => isDifference(metric) ? a - b : b ? (a / b - 1) * 100 : null;

  // Several months taken together: a total for counts, a rate for ratios and weighted rates, the
  // latest reading for readings. `list` holds only months with a complete figure.
  function together(list, metric) {
    const v = (key, k) => get({ view: 'month', key }, k).value, sum = k => list.reduce((n, key) => n + v(key, k), 0);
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
  // It needs a year of them, so a short run is never called an average.
  function sinceStart(p, metric) {
    const a = get(p, metric), n = span(p.view), past = [];
    for (let key = START; key < p.key; key = addMonths(key, n)) { const x = { view: p.view, key }; if (get(x, metric).status === 'ok') past.push(x); }
    if (a.status !== 'ok' || past.length < 12 / n) return null;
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

  // Each calendar year's total or rate, from the year before Factory. Null unless all 12 months are finished and held.
  function annual(metric) {
    const out = [];
    for (let y = +BEFORE.slice(0, 4); y <= +thisMonth.slice(0, 4); y++) {
      const list = held(metric, `${y}-01-01`, `${y}-12-01`);
      out.push({ year: y, value: list.length === 12 ? together(list, metric) : null });
    }
    return out;
  }

  function periods(view) {
    const start = m => view === 'quarter' ? quarterStart(m) : m;
    const keys = data.metrics.filter(m => ANCHORS.includes(m.metric) && m.value != null).map(m => start(m.month));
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
    return m ? { view, key: view === 'quarter' ? quarterStart(m) : m } : null;
  };
  // Notes attached to the monthly figures behind a period.
  const notesFor = (p, metrics) => [...new Set(months(p).flatMap(m => metrics.map(k => cell.get(`${m}|${k}`)?.note)).filter(Boolean))];
  // Jersey Mutual's source breakdowns: the months inside the period added together or, failing
  // that, one longer breakdown that spans it.
  function quoteSources(p) {
    const all = data.quoteSources ?? [], ms = months(p);
    const inside = all.filter(s => s.first_month >= ms[0] && s.last_month <= ms.at(-1));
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
  // Enquiries by route for each year, starting with the year before Factory. The monthly reports are used
  // while they gave a split, then Jersey Mutual's quote sources. A breakdown that covers a month already
  // counted is left out, so nothing is counted twice.
  function routesByYear() {
    const routeOf = s => Object.keys(ROUTE_SOURCES).find(r => ROUTE_SOURCES[r].includes(s)) ?? 'other';
    const blocks = new Map(), out = [];
    for (const s of data.quoteSources ?? []) {
      const k = `${s.first_month}|${s.last_month}`;
      if (!blocks.has(k)) blocks.set(k, { months: [], rows: [] });
      const b = blocks.get(k); b.rows.push(s);
      if (!b.months.length) for (let m = s.first_month; m <= s.last_month; m = addMonths(m, 1)) b.months.push(m);
    }
    const byLength = [...blocks.values()].sort((a, b) => a.months.length - b.months.length);
    for (let year = +BEFORE.slice(0, 4); year <= +thisMonth.slice(0, 4); year++) {
      const counts = Object.fromEntries(Object.keys(ROUTE_SOURCES).map(r => [r, 0])), seen = new Set();
      let logged = false;
      for (let m = `${year}-01-01`; m <= `${year}-12-01`; m = addMonths(m, 1)) {
        const split = ['referral', 'digital', 'offline', 'other'].map(r => [r, cell.get(`${m}|route_${r}`)?.value]);
        if (split.some(([, v]) => v == null)) continue;
        split.forEach(([r, v]) => { counts[r] += v; }); seen.add(m);
      }
      for (const b of byLength) {
        if (b.months.some(m => seen.has(m) || +m.slice(0, 4) !== year)) continue;
        b.rows.forEach(s => { counts[routeOf(s.source)] += s.quotes; }); b.months.forEach(m => seen.add(m)); logged = true;
      }
      if (seen.size) out.push({ year, months: [...seen].sort(), counts, total: Object.values(counts).reduce((a, b) => a + b, 0), logged });
    }
    return out;
  }
  return { get, change, annual, routesByYear, sinceStart, growth, yearly, quoteSources, periods, latest, latestSales, notesFor, reportedAs, thisMonth };
}
