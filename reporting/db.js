import pg from 'pg';

// Return DATE columns as plain YYYY-MM-DD strings and NUMERIC as numbers.
pg.types.setTypeParser(1082, v => v);
pg.types.setTypeParser(1700, Number);

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS metrics (
  month date NOT NULL, metric text NOT NULL, source text NOT NULL,
  value numeric, rank int NOT NULL DEFAULT 1, note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (month, metric, source));
-- One value per month and metric: the lowest rank wins. 0 = Typeform form counts,
-- or a known gap, 1 = verified report or workbook, 2 = live API, 3 = fallback.
CREATE OR REPLACE VIEW monthly_report AS
  SELECT DISTINCT ON (month, metric) month, metric, value, source, note, updated_at
  FROM metrics ORDER BY month, metric, rank, updated_at DESC;
CREATE TABLE IF NOT EXISTS published (
  year int NOT NULL, quarter int NOT NULL, metric text NOT NULL, value numeric NOT NULL, source text,
  PRIMARY KEY (year, quarter, metric));
CREATE TABLE IF NOT EXISTS spend_items (
  ref text PRIMARY KEY, month date NOT NULL, invoice text, issued date, description text,
  item text NOT NULL, grp text NOT NULL, amount numeric NOT NULL);
CREATE TABLE IF NOT EXISTS placements (
  id serial PRIMARY KEY, year int NOT NULL, quarter int NOT NULL, month int,
  media text, ref text, execution text, format text, schedule text, source text);
CREATE TABLE IF NOT EXISTS annual (
  fy text NOT NULL, section text NOT NULL, line text NOT NULL, kind text NOT NULL, value numeric NOT NULL, source text,
  PRIMARY KEY (fy, section, line, kind));
CREATE TABLE IF NOT EXISTS channels (
  month date NOT NULL, channel text NOT NULL, sessions int NOT NULL, PRIMARY KEY (month, channel));
-- Where Jersey Mutual says its quotes came from. Only some periods are broken down.
CREATE TABLE IF NOT EXISTS quote_sources (
  first_month date NOT NULL, last_month date NOT NULL, source text NOT NULL, quotes int NOT NULL,
  PRIMARY KEY (first_month, last_month, source));
-- How many of those quotes became policies, where Jersey Mutual said.
ALTER TABLE quote_sources ADD COLUMN IF NOT EXISTS taken_up int;
-- Entries through the website's own forms: totals only, by form and by the ad that led there.
CREATE TABLE IF NOT EXISTS site_forms (
  month date NOT NULL, metric text NOT NULL, form_id text NOT NULL, name text NOT NULL, source text NOT NULL, campaign text NOT NULL, ad text NOT NULL,
  completed int NOT NULL, unfinished int NOT NULL, PRIMARY KEY (month, metric, form_id, source, campaign, ad));
CREATE TABLE IF NOT EXISTS login_codes (
  email text PRIMARY KEY, hash text NOT NULL, expires_at timestamptz NOT NULL, tries int NOT NULL DEFAULT 0,
  sent_at timestamptz NOT NULL DEFAULT now(), sends int NOT NULL DEFAULT 1, hour_from timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS legacy_snapshot (
  path text NOT NULL, payload jsonb NOT NULL, fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (path, fetched_at));
CREATE TABLE IF NOT EXISTS sync_runs (
  id serial PRIMARY KEY, source text NOT NULL, ok boolean NOT NULL, detail text, ran_at timestamptz NOT NULL DEFAULT now());
`;

export const migrate = () => pool.query(SCHEMA);

export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally { c.release(); }
}

export const upsertMetric = (c, m) => c.query(
  `INSERT INTO metrics (month, metric, source, value, rank, note) VALUES ($1,$2,$3,$4,$5,$6)
   ON CONFLICT (month, metric, source) DO UPDATE SET value = $4, rank = $5, note = $6, updated_at = now()`,
  [m.month, m.metric, m.source, m.value ?? null, m.rank ?? 1, m.note ?? null]);

// Upserts metrics, published figures, invoice lines and annual figures; placements are
// replaced one source report at a time, so an import can be re-run safely.
export function importData(d) {
  return tx(async c => {
    for (const m of d.metrics ?? []) await upsertMetric(c, m);
    for (const p of d.published ?? []) await c.query(
      `INSERT INTO published VALUES ($1,$2,$3,$4,$5) ON CONFLICT (year, quarter, metric) DO UPDATE SET value = $4, source = $5`,
      [p.year, p.quarter, p.metric, p.value, p.source]);
    for (const s of d.spend_items ?? []) await c.query(
      `INSERT INTO spend_items VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (ref) DO UPDATE SET month=$2, invoice=$3, issued=$4, description=$5, item=$6, grp=$7, amount=$8`,
      [s.ref, s.month, s.invoice, s.issued, s.description, s.item, s.grp, s.amount]);
    // The campaign list is replaced whole for its year, so one that starts or stops leaves no old row.
    const years = [...new Set((d.annual ?? []).filter(a => a.section === 'campaigns').map(a => a.fy))];
    await c.query("DELETE FROM annual WHERE section = 'campaigns' AND fy = ANY($1)", [years]);
    for (const a of d.annual ?? []) await c.query(
      `INSERT INTO annual VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (fy, section, line, kind) DO UPDATE SET value=$5, source=$6`,
      [a.fy, a.section, a.line, a.kind, a.value, a.source]);
    for (const s of d.quote_sources ?? []) await c.query(
      `INSERT INTO quote_sources (first_month, last_month, source, quotes, taken_up) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (first_month, last_month, source) DO UPDATE SET quotes=$4, taken_up=$5`,
      [s.first_month, s.last_month, s.source, s.quotes, s.taken_up ?? null]);
    const pl = d.placements ?? [];
    await c.query('DELETE FROM placements WHERE source = ANY($1)', [[...new Set(pl.map(p => p.source))]]);
    for (const p of pl) await c.query(
      `INSERT INTO placements (year, quarter, month, media, ref, execution, format, schedule, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [p.year, p.quarter, p.month, p.media, p.ref, p.execution, p.format, p.schedule, p.source]);
    return Object.fromEntries(['metrics', 'published', 'spend_items', 'placements', 'annual', 'quote_sources'].map(k => [k, d[k]?.length ?? 0]));
  });
}

export async function reportData() {
  const q = async s => (await pool.query(s)).rows;
  const [metrics, published, spend, placements, annual, channels, quoteSources, siteForms, syncs] = await Promise.all([
    q('SELECT month, metric, value, source, note FROM monthly_report ORDER BY month'),
    q('SELECT year, quarter, metric, value, source FROM published'),
    q('SELECT month, item, grp, sum(amount) AS amount FROM spend_items GROUP BY 1,2,3 ORDER BY 1'),
    q('SELECT year, quarter, month, media, ref, execution, format, schedule FROM placements ORDER BY id'),
    q('SELECT fy, section, line, kind, value, source FROM annual'),
    q('SELECT month, channel, sessions FROM channels ORDER BY month'),
    q('SELECT first_month, last_month, source, quotes, taken_up FROM quote_sources ORDER BY quotes DESC'),
    q('SELECT month, metric, form_id, name, source, campaign, ad, completed, unfinished FROM site_forms ORDER BY month'),
    q('SELECT DISTINCT ON (source) source, ok, ran_at FROM sync_runs ORDER BY source, ran_at DESC'),
  ]);
  return { metrics, published, spend, placements, annual, channels, quoteSources, siteForms, syncs };
}
