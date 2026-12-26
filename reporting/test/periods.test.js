import test from 'node:test';
import assert from 'node:assert/strict';
import { model, label, shift, lastYear, addMonths, fillZeros, jmQuarter } from '../public/periods.js';

const m = (month, metric, value, note) => ({ month: month + '-01', metric, value, source: 't', note });
const base = { metrics: [], published: [], spend: [] };
const Q = key => ({ view: 'quarter', key: key + '-01' }), M = key => ({ view: 'month', key: key + '-01' });

test('period arithmetic crosses years', () => {
  assert.equal(addMonths('2026-01-01', -1), '2025-12-01');
  assert.equal(label(shift(Q('2026-01'), -1)), 'Q4 2025');
  assert.equal(label(lastYear(M('2026-09'))), 'September 2025');
});

test('a quarter adds up its months and compares year on year', () => {
  const d = { ...base, metrics: [['2026-07', 60], ['2026-08', 50], ['2026-09', 70], ['2025-07', 90], ['2025-08', 60], ['2025-09', 50]].map(([k, v]) => m(k, 'applications', v)) };
  const x = model(d, '2026-12-26');
  assert.equal(x.get(Q('2026-07'), 'applications').value, 180);
  assert.equal(Math.round(x.change(Q('2026-07'), Q('2025-07'), 'applications')), -10);
});

test('a tracking gap makes the quarter missing, never a low total', () => {
  const d = { ...base, metrics: [m('2025-10', 'sessions', 1500), m('2025-11', 'sessions', null, 'gap'), m('2025-12', 'sessions', null, 'gap')] };
  const g = model(d, '2026-12-26').get(Q('2025-10'), 'sessions');
  assert.equal(g.value, null);
  assert.equal(g.note, 'gap');
});

test('the running quarter is to date and is not compared', () => {
  const d = { ...base, metrics: [m('2026-10', 'applications', 60), m('2026-11', 'applications', 40), m('2025-10', 'applications', 1), m('2025-11', 'applications', 1), m('2025-12', 'applications', 1)] };
  const x = model(d, '2026-12-26');
  assert.deepEqual([x.get(Q('2026-10'), 'applications').value, x.get(Q('2026-10'), 'applications').status], [100, 'progress']);
  assert.equal(x.change(Q('2026-10'), Q('2025-10'), 'applications'), null);
  const gap = { ...base, metrics: [m('2026-11', 'applications', 40)] };
  assert.equal(model(gap, '2026-12-26').get(Q('2026-10'), 'applications').value, null);
});

test('a published quarter is noted beside the monthly count, and ignored from before the online form', () => {
  const pub = (year, quarter, value) => ({ year, quarter, metric: 'applications', value });
  const d = { ...base, metrics: [m('2023-05', 'applications', 7), ...[['2024-10', 10], ['2024-11', 20], ['2024-12', 30]].map(([k, v]) => m(k, 'applications', v))], published: [pub(2023, 2, 90), pub(2024, 4, 50)] };
  const x = model(d, '2026-12-26');
  assert.equal(x.get(Q('2023-04'), 'applications').value, null);
  assert.equal(x.reportedAs(Q('2023-04')), null);
  assert.equal(x.get(Q('2024-10'), 'applications').value, 60);
  assert.equal(x.reportedAs(Q('2024-10')), 50);
});

test('a quarterly rate is weighted by volume and changes in points', () => {
  const d = { ...base, metrics: [['2025-01', 50, 100], ['2025-02', 50, 100], ['2025-03', 20, 400], ['2024-01', 25, 1], ['2024-02', 25, 1], ['2024-03', 25, 1]].flatMap(([k, r, n]) => [m(k, 'strike_rate', r), m(k, 'quotes_issued', n)]) };
  const x = model(d, '2026-12-26');
  assert.equal(x.get(Q('2025-01'), 'strike_rate').value, 30);
  assert.equal(x.change(Q('2025-01'), Q('2024-01'), 'strike_rate'), 5);
});

test('part of a quarter of sales figures says which months, and is not compared', () => {
  const d = { ...base, metrics: [['2026-07', 5], ['2026-08', 6], ['2025-07', 1], ['2025-08', 1], ['2025-09', 1]].map(([k, v]) => m(k, 'quotes_issued', v)) };
  const x = model(d, '2026-12-26'), g = x.get(Q('2026-07'), 'quotes_issued');
  assert.deepEqual([g.value, g.status, g.note], [11, 'partial', 'Jul and Aug only']);
  assert.equal(x.change(Q('2026-07'), Q('2025-07'), 'quotes_issued'), null);
  const whole = { ...d, published: [{ year: 2026, quarter: 3, metric: 'quotes_issued', value: 20 }] };
  assert.equal(model(whole, '2026-12-26').get(Q('2026-07'), 'quotes_issued').value, 20);
});

test('part of a quarter of the report split says which months', () => {
  const g = model({ ...base, metrics: [m('2024-01', 'route_digital', 6)] }, '2026-12-26').get(Q('2024-01'), 'route_digital');
  assert.deepEqual([g.value, g.status, g.note], [6, 'partial', 'Jan only']);
});

const run = (from, n, metric, value) => Array.from({ length: n }, (_, i) => m(addMonths(from + '-01', i).slice(0, 7), metric, value(i)));

test('the average since January 2021 leaves out earlier periods and needs a year behind it', () => {
  const d = { ...base, metrics: [m('2020-12', 'quotes_issued', 999), ...run('2021-01', 14, 'quotes_issued', i => i === 13 ? 30 : 20), ...run('2021-06', 9, 'ad_clicks', () => 5)] };
  const x = model(d, '2026-12-26'), g = x.sinceStart(M('2022-02'), 'quotes_issued');
  assert.deepEqual([g.change, g.average, g.periods, g.from.key], [50, 20, 13, '2021-01-01']);
  assert.equal(x.sinceStart(M('2021-12'), 'quotes_issued'), null);
  assert.equal(x.sinceStart(M('2022-02'), 'ad_clicks'), null);
});

test('the year before Factory is a baseline only when all 12 months are held', () => {
  const years = (metric, a, b, c) => [...run('2020-01', 12, metric, () => a), ...run('2021-01', 12, metric, () => b), ...run('2022-01', 12, metric, () => c)];
  const x = model({ ...base, metrics: [...years('quotes_issued', 20, 10, 30), ...years('strike_rate', 40, 50, 55), ...years('ad_clicks', 1, 1, 1).slice(1)] }, '2026-12-26');
  const g = x.growth('quotes_issued');
  assert.deepEqual([g.before, g.first.value, g.change, g.onBefore], [240, 120, 200, 50]);
  assert.deepEqual([x.growth('strike_rate').before, x.growth('strike_rate').onBefore], [40, 15]);
  assert.equal(x.growth('ad_clicks').before, null);
  assert.deepEqual(x.yearly('quotes_issued')[0], { year: 2020, months: 12, value: 20 });
  assert.equal(x.yearly('ad_clicks')[0].year, 2021);
});

test('growth compares the first full year with the latest, and never overlaps them', () => {
  const d = { ...base, metrics: [...run('2021-03', 12, 'applications', () => 10), ...run('2025-01', 14, 'applications', i => i < 2 ? 99 : 15), ...run('2025-01', 20, 'contacts', () => 1),
    ...run('2021-01', 12, 'quotes_issued', () => 10), ...run('2021-01', 12, 'strike_rate', () => 40), ...run('2022-01', 12, 'quotes_issued', () => 10), ...run('2022-01', 12, 'strike_rate', () => 50)] };
  const x = model(d, '2026-12-26'), g = x.growth('applications');
  assert.deepEqual([g.first.from, g.first.value, g.last.from, g.last.value, g.change], ['2021-03-01', 120, '2025-03-01', 180, 50]);
  assert.equal(x.growth('contacts'), null);
  assert.equal(x.growth('strike_rate').change, 10);
  assert.deepEqual(x.yearly('applications').slice(0, 2), [{ year: 2021, months: 10, value: 10 }, { year: 2022, months: 2, value: 10 }]);
});

test('policies in force are the latest reading, never a sum', () => {
  const d = { ...base, metrics: [m('2025-10', 'policy_count', 300), m('2025-11', 'policy_count', 290)] };
  assert.equal(model(d, '2026-12-26').get(Q('2025-10'), 'policy_count').value, 290);
});

test('financial year quarters start in October', () => {
  assert.equal(jmQuarter('2025-10-01'), 'Q1 2025/26');
  assert.equal(jmQuarter('2026-07-01'), 'Q4 2025/26');
});

test('ratios divide totals, not averages of months', () => {
  const d = { ...base, metrics: [['2026-07', 10, 100], ['2026-08', 10, 1000], ['2026-09', 10, 100]].flatMap(([k, a, s]) => [m(k, 'applications', a), m(k, 'sessions', s)]) };
  assert.equal(model(d, '2026-12-26').get(Q('2026-07'), 'conversion').value, 2.5);
});

test('months without responses count as zero', () => {
  assert.deepEqual(fillZeros({ '2025-12-01': 2, '2026-02-01': 1 }, '2026-03-01'), { '2025-12-01': 2, '2026-01-01': 0, '2026-02-01': 1, '2026-03-01': 0 });
});

test('quote sources add up the months of a quarter, or fall back to a longer breakdown', () => {
  const s = (a, b, source, quotes, taken_up) => ({ first_month: a + '-01', last_month: b + '-01', source, quotes, taken_up });
  const d = { ...base, metrics: [m('2022-01', 'quotes_issued', 9), m('2022-02', 'quotes_issued', 5)],
    quoteSources: [s('2022-01', '2022-01', 'Radio', 4, 1), s('2022-02', '2022-02', 'Radio', 5, 2), s('2022-01', '2022-01', 'Website', 3, 3), s('2022-07', '2022-12', 'Radio', 8, null)] };
  const x = model(d, '2026-12-26'), q = x.quoteSources(Q('2022-01'));
  assert.deepEqual(q.rows, [{ source: 'Radio', quotes: 9, taken: 3 }, { source: 'Website', quotes: 3, taken: 3 }]);
  assert.deepEqual([q.quotes, q.taken, q.issued, q.spans, q.months.length], [12, 6, 14, false, 2]);
  const w = x.quoteSources(M('2022-08'));
  assert.deepEqual([w.spans, w.quotes, w.taken, w.issued, w.months.length], [true, 8, null, null, 6]);
  assert.equal(x.quoteSources(Q('2022-04')), null);
});

test('enquiry routes use the reports first, then quote sources, and count no month twice', () => {
  const s = (a, b, source, quotes) => ({ first_month: a + '-01', last_month: b + '-01', source, quotes });
  const split = (month, ...v) => ['referral', 'digital', 'offline', 'other'].map((r, i) => m(month, `route_${r}`, v[i]));
  const d = { ...base, metrics: [...split('2023-12', 1, 2, 3, 4), ...split('2024-01', 5, 6, 7, 8)], quoteSources: [s('2024-01', '2024-01', 'Radio', 90), s('2024-03', '2024-06', 'Radio', 90),
    s('2024-04', '2024-04', 'JMIS website', 10), s('2024-04', '2024-04', 'Former member', 2), s('2024-04', '2024-04', 'Replacement policy (CoT)', 3), s('2024-04', '2024-04', 'Something new', 1), s('2025-07', '2025-08', 'Television', 4)] };
  const [a, b, c, ...rest] = model(d, '2026-12-26').routesByYear();
  assert.deepEqual([a.year, a.counts.referral, a.total, a.logged], [2023, 1, 10, false]);
  assert.deepEqual([b.months, b.counts, b.total], [['2024-01-01', '2024-04-01'], { referral: 7, digital: 16, offline: 7, other: 9, replacement: 3 }, 42]);
  assert.deepEqual([c.year, c.months.length, c.counts.offline, rest.length], [2025, 2, 4, 0]);
});

test('periods before online applications are offered when quotes are held', () => {
  const d = { ...base, metrics: [m('2018-01', 'quotes_issued', 5), m('2024-01', 'applications', 3), m('2024-02', 'ad_clicks', 3)] };
  assert.deepEqual(model(d, '2026-12-26').periods('month').map(p => p.key), ['2018-01-01', '2024-01-01']);
});

test('a calendar year has a figure only when all 12 months are finished and held', () => {
  const x = model({ ...base, metrics: [...run('2024-02', 11, 'quotes_issued', () => 10), ...run('2025-01', 24, 'quotes_issued', () => 10), ...run('2025-01', 24, 'strike_rate', () => 40)] }, '2026-12-26');
  const by = k => Object.fromEntries(x.annual(k).map(y => [y.year, y.value]));
  assert.deepEqual(by('quotes_issued'), { 2020: null, 2021: null, 2022: null, 2023: null, 2024: null, 2025: 120, 2026: null });
  assert.equal(by('strike_rate')[2025], 40);
});
