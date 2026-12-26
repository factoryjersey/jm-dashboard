import express from 'express';
import { fileURLToPath } from 'node:url';
import { migrate, importData, reportData, pool } from './db.js';
import { syncAll } from './sync.js';
import { CODE_MINUTES, SESSION_MS, addresses, issueCode, normalise, same, sealer, sendCode, useCode } from './auth.js';

const { SESSION_SECRET, IMPORT_TOKEN, RESEND_API_KEY, LOGIN_FROM, ALLOWED_EMAILS, PORT = 3000, NODE_ENV } = process.env;
if (!SESSION_SECRET || !IMPORT_TOKEN || !RESEND_API_KEY || !LOGIN_FROM) throw new Error('SESSION_SECRET, IMPORT_TOKEN, RESEND_API_KEY and LOGIN_FROM must be set');
const allowed = addresses(ALLOWED_EMAILS);
if (!allowed.size) throw new Error('ALLOWED_EMAILS must list at least one address');
const seals = sealer(SESSION_SECRET);

const pub = fileURLToPath(new URL('./public', import.meta.url));
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  next();
});
app.get('/healthz', async (req, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });

const cookie = (req, name) => new RegExp(`(?:^|; )${name}=([^;]+)`).exec(req.headers.cookie ?? '')?.[1];
const cookieOptions = maxAge => ({ httpOnly: true, sameSite: 'lax', secure: NODE_ENV === 'production', maxAge });
// The list is checked on every request, so taking an address off it signs that person out.
const signedIn = req => allowed.has(seals.open('session', cookie(req, 'jm')));

const attempts = new Map();
setInterval(() => attempts.clear(), 15 * 60e3).unref();
const limit = (req, res, next) => {
  const n = attempts.get(req.ip) ?? 0;
  if (n >= 10) return res.redirect(303, '/login?wait=1');
  attempts.set(req.ip, n + 1);
  next();
};
const form = express.urlencoded({ extended: false, limit: '2kb' });
// The answer is the same for every address, so the form does not reveal who has access.
app.post('/login', limit, form, (req, res) => {
  const email = normalise(req.body?.email).slice(0, 254), wait = CODE_MINUTES * 60e3;
  if (allowed.has(email)) issueCode(pool, seals, email)
    .then(code => code && sendCode({ key: RESEND_API_KEY, from: LOGIN_FROM, to: email, code }))
    .catch(e => console.error('login code', e.message));
  res.cookie('jm_wait', seals.seal('wait', email, Date.now() + wait), cookieOptions(wait));
  res.redirect(303, '/login?code=1');
});
app.post('/login/code', limit, form, async (req, res) => {
  const email = seals.open('wait', cookie(req, 'jm_wait'));
  if (!email) return res.redirect(303, '/login?late=1');
  if (!allowed.has(email) || !await useCode(pool, seals, email, req.body?.code)) return res.redirect(303, '/login?code=1&again=1');
  attempts.delete(req.ip);
  res.clearCookie('jm_wait', cookieOptions());
  res.cookie('jm', seals.seal('session', email, Date.now() + SESSION_MS), cookieOptions(SESSION_MS));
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
