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
export const WEIGHTED = { retention: 'renewals_invited', strike_rate: 'quotes_issued' };
// Readings at the start of a month. A quarter shows its latest one, never a sum.
export const READINGS = ['policy_count', 'total_sums_insured', 'gwp'];
// Can be negative, so a change is an amount, not a percentage.
const NET = ['net_policies', 'net_premium'];
// Jersey Mutual's own sales figures arrive in batches, so an incomplete quarter is shown
// with the months it covers instead of being left blank.
export const SALES = ['premium_invited', 'renewals_invited', 'renewals_secured', 'retention', 'premium_lost', 'policies_lost',
  'quotes_issued', 'quotes_secured', 'strike_rate', 'buildings_insured', 'contents_insured', 'other_insured', 'new_premium',
  ...NET, ...READINGS];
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
  const publishedFor = (p, metric) => published.get(`${p.key.slice(0, 4)}|${quarterOf(p.key)}|${metric}`);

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
    if (have.length && SALES.includes(metric)) return { value: sum, status: 'partial', source, note: `${have.map(c => shortMonth(c.month)).join(' and ')} only` };
    const note = cells.find(c => c?.note)?.note;
    return { value: null, status: 'missing', note: note ?? (have.length ? `${have.length} of ${ms.length} months recorded` : null) };
  }

  // Change between two finished periods: a percentage, or the difference for rates and net figures.
  function change(p, base, metric) {
    const a = get(p, metric), b = get(base, metric);
    if (a.status !== 'ok' || b.status !== 'ok') return null;
    return isDifference(metric) ? a.value - b.value : b.value ? (a.value / b.value - 1) * 100 : null;
  }

  function periods(view) {
    const keys = data.metrics.filter(m => m.metric === 'applications' && m.value != null).map(m => view === 'quarter' ? quarterStart(m.month) : m.month);
    if (view === 'quarter') for (const p of data.published) keys.push(`${p.year}-${String(p.quarter * 3 - 2).padStart(2, '0')}-01`);
    return [...new Set(keys)].filter(k => k <= thisMonth).sort().map(key => ({ view, key }))
      .filter(p => get(p, 'applications').value != null);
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
  return { get, change, periods, latest, latestSales, notesFor, reportedAs, thisMonth };
}
