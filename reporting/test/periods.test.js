import test from 'node:test';
import assert from 'node:assert/strict';
import { model, label, shift, lastYear, addMonths, fillZeros } from '../public/periods.js';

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

test('published quarters fill in where monthly counts do not exist', () => {
  const d = { ...base, metrics: [m('2023-05', 'applications', 23)], published: [{ year: 2023, quarter: 2, metric: 'applications', value: 145 }] };
  const x = model(d, '2026-12-26');
  assert.equal(x.get(Q('2023-04'), 'applications').value, 145);
  assert.equal(x.monthlyTotal(Q('2023-04')), null);
});

test('a published quarter wins, and the differing monthly total is reported', () => {
  const d = { ...base, metrics: [['2024-10', 114], ['2024-11', 84], ['2024-12', 80]].map(([k, v]) => m(k, 'applications', v)), published: [{ year: 2024, quarter: 4, metric: 'applications', value: 244 }] };
  const x = model(d, '2026-12-26');
  assert.equal(x.get(Q('2024-10'), 'applications').value, 244);
  assert.equal(x.monthlyTotal(Q('2024-10')), 278);
});

test('ratios divide totals, not averages of months', () => {
  const d = { ...base, metrics: [['2026-07', 10, 100], ['2026-08', 10, 1000], ['2026-09', 10, 100]].flatMap(([k, a, s]) => [m(k, 'applications', a), m(k, 'sessions', s)]) };
  assert.equal(model(d, '2026-12-26').get(Q('2026-07'), 'conversion').value, 2.5);
});

test('months without responses count as zero', () => {
  assert.deepEqual(fillZeros({ '2025-12-01': 2, '2026-02-01': 1 }, '2026-03-01'), { '2025-12-01': 2, '2026-01-01': 0, '2026-02-01': 1, '2026-03-01': 0 });
});
