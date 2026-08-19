import crypto from 'node:crypto';
import { setting, setSetting } from './db.js';

const PIN_KEY = 'pin_hash';
const SECRET_KEY = 'auth_secret';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function ensurePin() {
  if (!setting(PIN_KEY)) {
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    setSetting(PIN_KEY, hashPin(pin));
    console.log(`[auth] Generated initial login PIN: ${pin} (stored for next startups)`);
  }
  return setting(PIN_KEY);
}

export function hashPin(pin) {
  return crypto.createHash('sha256').update(`daydeck:${pin}`).digest('hex');
}

export function verifyPin(pin) {
  const stored = setting(PIN_KEY);
  return !!stored && stored === hashPin(String(pin));
}

function getSecret() {
  let secret = setting(SECRET_KEY);
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    setSetting(SECRET_KEY, secret);
  }
  return secret;
}

export function signToken() {
  const exp = (Date.now() + SESSION_TTL_MS).toString(36);
  const sig = crypto.createHmac('sha256', getSecret()).update(exp).digest('hex');
  return `${exp}.${sig}`;
}

export function verifyToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig) return false;
  const want = crypto.createHmac('sha256', getSecret()).update(exp).digest('hex');
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) {
    return false;
  }
  return Number.parseInt(exp, 36) > Date.now();
}
