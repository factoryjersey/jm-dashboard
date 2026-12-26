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

export function model(data, now) {
  const thisMonth = now.slice(0, 7) + '-01';
  const cell = new Map(data.metrics.map(m => [`${m.month}|${m.metric}`, m]));
  for (const s of data.spend) {
    const k = `${s.month}|media_spend`, c = cell.get(k);
    cell.set(k, { month: s.month, metric: 'media_spend', value: (c?.value ?? 0) + s.amount, source: 'Factory media invoices' });
  }
  const published = new Map(data.published.map(p => [`${p.year}|${p.quarter}|${p.metric}`, p.value]));

  // status: 'ok' | 'progress' (period still running, value is to date) | 'missing'
  function get(p, metric) {
    const r = RATIOS[metric];
    if (r) {
      const a = get(p, r.top), b = get(p, r.bottom);
      if (a.value == null || !b.value) return { value: null, status: 'missing', note: a.note ?? b.note };
      return { value: a.value / b.value * r.scale, status: a.status === 'ok' && b.status === 'ok' ? 'ok' : 'progress' };
    }
    // Published quarters are what the client has already been given, and the only basis
    // that runs back to 2018, so they win over adding up the monthly form counts.
    if (p.view === 'quarter') {
      const v = published.get(`${p.key.slice(0, 4)}|${quarterOf(p.key)}|${metric}`);
      if (v != null) return { value: v, status: 'ok', source: 'Factory quarterly reports' };
    }
    const ms = months(p), cells = ms.map(m => cell.get(`${m}|${metric}`));
    const have = cells.filter(c => c?.value != null);
    const sum = have.reduce((n, c) => n + c.value, 0);
    const source = [...new Set(have.map(c => c.source))].join(', ');
    const running = ms.includes(thisMonth);
    if (have.length === ms.length) return { value: sum, status: running ? 'progress' : 'ok', source };
    // The current quarter shows its total so far, but only if no finished month is missing.
    if (running && have.length && ms.every((m, i) => m >= thisMonth || cells[i]?.value != null)) return { value: sum, status: 'progress', source };
    const note = cells.find(c => c?.note)?.note;
    return { value: null, status: 'missing', note: note ?? (have.length ? `${have.length} of ${ms.length} months recorded` : null) };
  }

  // Percentage change, only between two finished periods.
  function change(p, base, metric) {
    const a = get(p, metric), b = get(base, metric);
    return a.status === 'ok' && b.status === 'ok' && b.value ? (a.value / b.value - 1) * 100 : null;
  }

  function periods(view) {
    const keys = data.metrics.filter(m => m.metric === 'applications' && m.value != null).map(m => view === 'quarter' ? quarterStart(m.month) : m.month);
    if (view === 'quarter') for (const p of data.published) keys.push(`${p.year}-${String(p.quarter * 3 - 2).padStart(2, '0')}-01`);
    return [...new Set(keys)].filter(k => k <= thisMonth).sort().map(key => ({ view, key }))
      .filter(p => get(p, 'applications').value != null);
  }
  const latest = view => periods(view).filter(p => get(p, 'applications').status === 'ok').at(-1) ?? periods(view).at(-1);

  // The monthly total behind a published quarter, when the two differ.
  function monthlyTotal(p) {
    if (p.view !== 'quarter') return null;
    const v = published.get(`${p.key.slice(0, 4)}|${quarterOf(p.key)}|applications`);
    const cells = months(p).map(m => cell.get(`${m}|applications`)?.value);
    const sum = cells.reduce((n, c) => n + c, 0);
    return v != null && cells.every(c => c != null) && sum !== v ? sum : null;
  }
  return { get, change, periods, latest, monthlyTotal, thisMonth };
}
