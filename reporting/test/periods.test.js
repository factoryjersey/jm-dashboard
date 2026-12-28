import test from 'node:test';
import assert from 'node:assert/strict';
import { model, label, shift, lastYear, addMonths, fillZeros, jmQuarter, siteRows, keepHighest } from '../public/periods.js';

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

test('the route split covers only whole years the reports tracked', () => {
  const split = (from, n) => ['referral', 'digital', 'offline', 'other'].flatMap((r, i) => run(from, n, `route_${r}`, () => i + 1));
  const list = model({ ...base, metrics: [...split('2023-01', 12), ...split('2024-01', 1)] }, '2026-12-26').routesByYear();
  assert.deepEqual(list, [{ year: 2023, counts: { route_referral: 12, route_digital: 24, route_offline: 36, route_other: 48 }, total: 120 }]);
});

test('digital uses Typeform for every month it covers, and compares the year so far with the same months', () => {
  const d = { ...base, metrics: [...run('2022-01', 25, 'digital_enquiries', () => 1).map(x => x.month < '2022-03' ? { ...x, note: 'Minimum: quotes only' } : x), ...run('2023-05', 32, 'applications', () => 10), ...run('2026-01', 3, 'applications', () => 5)] };
  const { years, same, counted } = model(d, '2026-03-20').digital();
  const Y = y => ({ view: 'year', key: `${y}-01-01` });
  assert.deepEqual([model(d, '2026-03-20').change(Y(2023), Y(2022), 'applications'), model(d, '2026-03-20').change(Y(2025), Y(2024), 'applications')], [null, 0]);
  assert.deepEqual([years.map(y => y.min), counted[0]], [[true, false, false, false, false], '2022-03-01']);
  assert.deepEqual(years.map(y => [y.year, y.value, y.typeform, y.ytd]), [[2022, 12, 0, false], [2023, 84, 8, false], [2024, 120, 12, false], [2025, 120, 12, false], [2026, 15, 3, true]]);
  assert.deepEqual([same.to, same.value, same.last, same.change], ['2026-02-01', 10, 20, -50]);
});

test('a calendar year has a figure only when no month is missing, and the current one is marked as so far', () => {
  const x = model({ ...base, metrics: [...run('2024-02', 11, 'quotes_issued', () => 10), ...run('2025-01', 24, 'quotes_issued', () => 10), ...run('2025-01', 24, 'strike_rate', () => 40)] }, '2026-12-26');
  const by = k => Object.fromEntries(x.annual(k).map(y => [y.year, y.value]));
  assert.deepEqual(by('quotes_issued'), { 2020: null, 2021: null, 2022: null, 2023: null, 2024: null, 2025: 120, 2026: 120 });
  assert.deepEqual(x.annual('quotes_issued').map(y => y.ytd), [false, false, false, false, false, false, true]);
  assert.equal(by('strike_rate')[2025], 40);
});

test('a year needs all 12 months, and the running one is to date against the same months', () => {
  const Y = y => ({ view: 'year', key: `${y}-01-01` });
  const d = { ...base, metrics: [...run('2024-01', 24, 'applications', i => i < 12 ? 10 : 20), ...run('2026-01', 3, 'applications', () => 5), ...run('2025-01', 11, 'sessions', () => 100), m('2026-01', 'sessions', 7), m('2026-03', 'sessions', 7)] };
  const x = model(d, '2026-03-20');
  assert.deepEqual([x.get(Y(2025), 'applications').value, x.change(Y(2025), Y(2024), 'applications')], [240, 100]);
  assert.deepEqual([x.get(Y(2025), 'sessions').value, x.get(Y(2025), 'sessions').note], [null, 'Missing Dec']);
  assert.deepEqual([x.get(Y(2026), 'applications').value, x.get(Y(2026), 'applications').status, x.change(Y(2026), Y(2025), 'applications')], [15, 'progress', -75]);
  assert.deepEqual([x.get(Y(2026), 'sessions').value, x.get(Y(2026), 'sessions').note], [null, 'Missing Feb']);
  assert.equal(label(Y(2025)), '2025');
});

test('a year uses the longest source breakdown and leaves out any that overlap it', () => {
  const s = (a, b, quotes) => ({ first_month: `${a}-01`, last_month: `${b}-01`, source: 'Website', quotes });
  const x = model({ ...base, quoteSources: [s('2024-01', '2024-01', 1), s('2024-03', '2024-11', 50), s('2024-04', '2024-04', 9), s('2024-12', '2024-12', 2)] }, '2026-03-20');
  assert.equal(x.quoteSources({ view: 'year', key: '2024-01-01' }).quotes, 53);
  assert.equal(x.quoteSources(M('2024-04')).quotes, 9);
});

test('the plan counts invoices, uses the platform until a month is invoiced, and leaves other budgets out', () => {
  const plan = (line, kind, value) => ({ fy: '2030/31', section: 'media_plan', line, kind, value }), s = (month, item, amount, grp = 'Digital') => ({ month: month + '-01', item, grp, amount });
  const d = { ...base, metrics: [m('2030-10', 'ad_spend', 91), m('2030-11', 'ad_spend', 80), m('2030-12', 'ad_spend', 30)],
    spend: [s('2030-10', 'Google Ads', 90), s('2030-10', 'Banners', 700, 'CSR activity'), s('2030-10', 'Extra', 10, 'Outdoor'), s('2029-12', 'Google Ads', 50)],
    annual: [plan('Google Ads', 'plan', 1200), plan('Google Ads', 'monthly', 100), plan('Google Ads', 'first_month', 1), plan('Paid social & LinkedIn', 'plan', 600), plan('Paid social & LinkedIn', 'monthly', 50), plan('Paid social & LinkedIn', 'first_month', 4)] };
  const b = model(d, '2030-12-20').mediaPlan(), [google, social, extra] = b.lines;
  assert.equal(google.spent, 200);
  assert.deepEqual([google.pace.spent, google.pace.budget, google.pace.to], [170, 200, '2030-11-01']);
  assert.equal(google.last, 50);
  assert.equal(social.pace, null);
  assert.equal(social.by.find(x => x.budget != null).month, '2031-01-01');
  assert.deepEqual([extra.name, extra.plan, extra.left], ['Extra', 0, -10]);
  assert.deepEqual(b.other, [{ name: 'Banners', amount: 700 }]);
  assert.deepEqual([b.plan, b.spent, b.lastFy], [1800, 210, '2029/30']);
  assert.equal(model(base, '2030-12-20').mediaPlan(), null);
});

test('the website\'s own forms add to Typeform, by form and by ad, and a split that does not add up is refused', () => {
  const ad = (source, formId, completed, unfinished) => ({ source, campaign: source === 'none' ? 'none' : 'spring', ad: source === 'none' ? 'none' : 'dog', formId, completed, unfinished });
  const row = { month: '2030-01', form: 'applications', completed: 4, unfinished: 2, byForm: [{ id: 'short', name: 'Short form' }, { id: 'long', name: 'Long form' }], byAd: [ad('none', 'short', 2, 0), ad('facebook', 'short', 1, 1), ad('none', 'long', 1, 1)] };
  const empty = { month: '2030-02', form: 'contacts', completed: 0, unfinished: 0, byForm: [], byAd: [] };
  const members = { month: '2030-01', form: 'paperless', completed: 9, unfinished: 0, byForm: [{ id: 'paperless', name: 'Go paperless' }], byAd: [ad('email', 'paperless', 9, 0)] };
  const x = model({ ...base, metrics: [m('2030-01', 'applications', 10)], siteForms: siteRows([row, empty, members]) }, '2030-02-20');
  const g = x.get(M('2030-01'), 'applications');
  assert.deepEqual([g.value, g.source], [14, 't, Website forms']);
  const f = x.forms(M('2030-01'));
  assert.deepEqual(f.forms.map(r => [r.name, r.completed, r.unfinished, r.rate]), [['Go paperless', 9, 0, 100], ['Short form', 3, 1, 75], ['Long form', 1, 1, 50]]);
  assert.deepEqual(f.ads.map(r => [r.ad, r.completed]), [['dog', 1]]);
  assert.deepEqual(x.forms(M('2030-02')).forms, []);
  assert.throws(() => siteRows([{ ...row, completed: 5 }]), /does not add up/);
});

test('a total stays when Typeform deletes entries or closes, and a covered month with none is zero', () => {
  assert.deepEqual(keepHighest({ a: 5, b: 3, c: 2 }, { a: 4, b: 6, d: 1 }), { a: 5, b: 6, c: 2, d: 1 });
  const s = month => ({ month, metric: 'applications', form_id: 'f', name: 'F', source: 'none', campaign: 'none', ad: 'none', completed: 2, unfinished: 0 });
  const x = model({ ...base, metrics: [m('2030-01', 'callbacks', 3)], siteForms: [s('2030-01-01'), s('2030-03-01')] }, '2030-04-20');
  assert.deepEqual(['2030-01', '2030-02', '2030-03'].map(k => x.get(M(k), 'callbacks').value), [3, 0, 0]);
  assert.equal(x.get(M('2030-02'), 'applications').value, 0);
  assert.equal(x.get(M('2030-04'), 'callbacks').value, null);
});
