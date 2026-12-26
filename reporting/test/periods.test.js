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

test('published quarters fill in only where monthly counts do not exist', () => {
  const pub = (year, quarter, value) => ({ year, quarter, metric: 'applications', value });
  const d = { ...base, metrics: [m('2023-05', 'applications', 7), ...[['2024-10', 10], ['2024-11', 20], ['2024-12', 30]].map(([k, v]) => m(k, 'applications', v))], published: [pub(2023, 2, 90), pub(2024, 4, 50)] };
  const x = model(d, '2026-12-26');
  assert.equal(x.get(Q('2023-04'), 'applications').value, 90);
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
