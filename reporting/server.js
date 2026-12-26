import express from 'express';
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { migrate, importData, reportData, pool } from './db.js';
import { syncAll } from './sync.js';

const { REPORT_PASSWORD, SESSION_SECRET, IMPORT_TOKEN, PORT = 3000, NODE_ENV } = process.env;
if (!REPORT_PASSWORD || !SESSION_SECRET || !IMPORT_TOKEN) throw new Error('REPORT_PASSWORD, SESSION_SECRET and IMPORT_TOKEN must be set');

const hash = s => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));
// The password is part of the signature, so changing it signs everyone out.
const sign = exp => createHmac('sha256', SESSION_SECRET).update(`${exp}.${REPORT_PASSWORD}`).digest('hex');
const DAYS = 30;

const pub = fileURLToPath(new URL('./public', import.meta.url));
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  next();
});
app.get('/healthz', async (req, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });

const signedIn = req => {
  const [exp, sig] = (/(?:^|; )jm=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '').split('.');
  return !!sig && +exp > Date.now() && same(sig, sign(exp));
};

const attempts = new Map();
setInterval(() => attempts.clear(), 15 * 60e3).unref();
app.post('/login', express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
  const n = attempts.get(req.ip) ?? 0;
  if (n >= 10) return res.redirect(303, '/login?wait=1');
  if (!same(req.body?.password ?? '', REPORT_PASSWORD)) { attempts.set(req.ip, n + 1); return res.redirect(303, '/login?again=1'); }
  attempts.delete(req.ip);
  const exp = Date.now() + DAYS * 864e5;
  res.cookie('jm', `${exp}.${sign(exp)}`, { httpOnly: true, sameSite: 'lax', secure: NODE_ENV === 'production', maxAge: DAYS * 864e5 });
  res.redirect(303, '/');
});
app.get('/login', (req, res) => res.sendFile('login.html', { root: pub }));
app.get('/style.css', (req, res) => res.sendFile('style.css', { root: pub }));

const token = (req, res, next) => same(req.headers.authorization ?? '', `Bearer ${IMPORT_TOKEN}`) ? next() : res.status(401).json({ error: 'Not authorised' });
app.post('/api/import', token, express.json({ limit: '5mb' }), async (req, res) => res.json(await importData(req.body)));
app.post('/api/sync', token, async (req, res) => res.json(await syncAll()));
app.get('/api/legacy', token, async (req, res) => res.json((await pool.query('SELECT path, payload, fetched_at FROM legacy_snapshot ORDER BY path')).rows));

app.use((req, res, next) => signedIn(req) ? next() : req.path.startsWith('/api/') ? res.status(401).json({ error: 'Sign in first' }) : res.redirect('/login'));
app.get('/api/data', async (req, res) => { res.set('Cache-Control', 'no-store'); res.json(await reportData()); });
app.use(express.static(pub));
app.use((err, req, res, next) => { console.error(err); res.status(err.status ?? 500).json({ error: err.status ? err.message : 'Something went wrong' }); });

await migrate();
app.listen(PORT, () => console.log(`JM reporting on :${PORT}`));
const sync = () => syncAll().catch(e => console.error('sync', e));
sync();
setInterval(sync, 6 * 3600e3);
