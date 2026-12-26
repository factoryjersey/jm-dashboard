import { createHmac, createHash, randomInt, timingSafeEqual } from 'node:crypto';

const DAYS = 30;
export const SESSION_MS = DAYS * 864e5;
export const CODE_MINUTES = 10;
const TRIES = 5, RESEND_SECONDS = 60, SENDS_PER_HOUR = 5;

const digest = s => createHash('sha256').update(String(s)).digest();
export const same = (a, b) => timingSafeEqual(digest(a), digest(b));
export const normalise = email => String(email ?? '').trim().toLowerCase();
export const addresses = list => new Set(String(list ?? '').split(',').map(normalise).filter(Boolean));

// Signed values for cookies. `use` keeps a "waiting for a code" cookie from working as a login.
export function sealer(secret) {
  const mac = (use, body) => createHmac('sha256', secret).update(`${use}|${body}`).digest('hex');
  return {
    seal(use, email, until) {
      const body = `${until}.${Buffer.from(email).toString('base64url')}`;
      return `${body}.${mac(use, body)}`;
    },
    // The address inside, or null if the value is expired, altered or meant for something else.
    open(use, value, now = Date.now()) {
      const [until, email, sig] = String(value ?? '').split('.');
      if (!sig || !(+until > now) || !same(sig, mac(use, `${until}.${email}`))) return null;
      return Buffer.from(email, 'base64url').toString();
    },
    code: (email, code) => mac('code', `${email}|${code}`),
  };
}

// Stores a new code and returns it, or null when one was sent too recently or too often.
export async function issueCode(db, seals, email) {
  const code = String(randomInt(1e6)).padStart(6, '0');
  const { rowCount } = await db.query(
    `INSERT INTO login_codes AS l (email, hash, expires_at) VALUES ($1, $2, now() + $3 * interval '1 minute')
     ON CONFLICT (email) DO UPDATE SET hash = $2, expires_at = now() + $3 * interval '1 minute', tries = 0, sent_at = now(),
       sends = CASE WHEN l.hour_from < now() - interval '1 hour' THEN 1 ELSE l.sends + 1 END,
       hour_from = CASE WHEN l.hour_from < now() - interval '1 hour' THEN now() ELSE l.hour_from END
     WHERE l.sent_at < now() - $4 * interval '1 second' AND (l.sends < $5 OR l.hour_from < now() - interval '1 hour')`,
    [email, seals.code(email, code), CODE_MINUTES, RESEND_SECONDS, SENDS_PER_HOUR]);
  return rowCount ? code : null;
}

// True once for the right code. Every guess counts, and a code stops working after five.
export async function useCode(db, seals, email, code) {
  const { rows } = await db.query('UPDATE login_codes SET tries = tries + 1 WHERE email = $1 AND expires_at > now() AND tries < $2 RETURNING hash', [email, TRIES]);
  const hash = seals.code(email, String(code ?? '').replace(/\s/g, ''));
  if (!rows.length || !same(rows[0].hash, hash)) return false;
  return (await db.query('UPDATE login_codes SET expires_at = now() WHERE email = $1 AND hash = $2 AND expires_at > now()', [email, hash])).rowCount === 1;
}

export async function sendCode({ key, from, to, code }) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(15e3),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: `${code} is your Jersey Mutual report code`,
      text: `Your code to sign in to the Jersey Mutual marketing report is ${code}.\n\nIt works once and expires in ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this email.` }),
  });
  if (!r.ok) throw new Error(`Resend answered ${r.status}`);
}
