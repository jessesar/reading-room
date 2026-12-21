// LAN access gate. Localhost passes; any other device needs the access code
// once, then is remembered by a cookie.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA } from './paths.js';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const COOKIE = 'rr_device';

// The access code and secret live in config.json next to any other keys,
// such as "vault". A file that has only those other keys gets a code added.
export function loadConfig() {
  const file = path.join(DATA, 'config.json');
  let cfg = {};
  try { const parsed = JSON.parse(fs.readFileSync(file, 'utf8')); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cfg = parsed; } catch {}
  if (cfg.code && cfg.secret) return cfg;
  const pick = (n) => Array.from(crypto.randomBytes(n), b => ALPHABET[b % ALPHABET.length]).join('');
  cfg = { ...cfg };
  if (!cfg.code) cfg.code = `${pick(4)}-${pick(4)}`;
  if (!cfg.secret) cfg.secret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  return cfg;
}

export const normalizeCode = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function isLocal(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

const token = (cfg) => crypto.createHmac('sha256', cfg.secret).update('device:' + normalizeCode(cfg.code)).digest('hex');

export function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function hasDevice(req, cfg) {
  const got = cookies(req)[COOKIE];
  if (!got) return false;
  const want = token(cfg);
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export function codeMatches(given, cfg) {
  const a = Buffer.from(normalizeCode(given).padEnd(8, '_').slice(0, 16));
  const b = Buffer.from(normalizeCode(cfg.code).padEnd(8, '_').slice(0, 16));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const deviceCookie = (cfg) =>
  `${COOKIE}=${token(cfg)}; Path=/; Max-Age=${400 * 864e2}; HttpOnly; SameSite=Lax`;
