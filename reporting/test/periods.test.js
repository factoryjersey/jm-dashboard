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

test('the five-year average uses only complete years and says which', () => {
  const years = [[2025, 30], [2024, 20], [2023, 10], [2021, 40], [2020, 50], [2019, 999]].map(([y, v]) => m(`${y}-03`, 'quotes_issued', v));
  const x = model({ ...base, metrics: [m('2026-03', 'quotes_issued', 50), ...years, m('2026-04', 'quotes_issued', 5), m('2025-04', 'quotes_issued', 5)] }, '2026-12-26');
  assert.deepEqual(x.onAverage(M('2026-03'), 'quotes_issued'), { change: 100, average: 25, years: [2025, 2024, 2023, 2021] });
  assert.equal(x.onAverage(M('2026-04'), 'quotes_issued'), null);
  const rate = model({ ...base, metrics: [['2026-03', 60], ['2025-03', 50], ['2024-03', 40]].flatMap(([k, v]) => [m(k, 'strike_rate', v), m(k, 'quotes_issued', 9)]) }, '2026-12-26');
  assert.equal(rate.onAverage(M('2026-03'), 'strike_rate').change, 15);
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

test('periods before online applications are offered when quotes are held', () => {
  const d = { ...base, metrics: [m('2018-01', 'quotes_issued', 5), m('2024-01', 'applications', 3), m('2024-02', 'ad_clicks', 3)] };
  assert.deepEqual(model(d, '2026-12-26').periods('month').map(p => p.key), ['2018-01-01', '2024-01-01']);
});
