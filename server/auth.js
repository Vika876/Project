import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { one, run } from './db.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 30;
export const COOKIE = 'rf_session';

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [alg, saltB64, keyB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const key = Buffer.from(keyB64, 'base64');
  const test = await scrypt(password, Buffer.from(saltB64, 'base64'), key.length);
  return crypto.timingSafeEqual(key, test);
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha(token), userId, expires.toISOString());
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.baseUrl.startsWith('https:'),
    expires,
    path: '/',
  });
}

export function destroySession(req, res) {
  const token = readCookie(req, COOKIE);
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
  res.clearCookie(COOKIE, { path: '/' });
}

export function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function currentUser(req) {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const row = one(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    sha(token),
    new Date().toISOString()
  );
  return row || null;
}

// Middleware: подтягивает пользователя в req.user
export function loadUser(req, _res, next) {
  req.user = currentUser(req);
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'יש להתחבר לחשבון' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user || !req.user.is_admin) return res.status(403).json({ error: 'למנהלים בלבד' });
  next();
}

// Защита от CSRF: изменяющие запросы к API принимаем только со своего origin
export function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.originalUrl.startsWith('/api/pay/webhook') || req.originalUrl.startsWith('/api/pay/grow/')) return next();
  const origin = req.headers.origin || req.headers.referer || '';
  if (!origin) return next(); // не-браузерные клиенты
  try {
    const host = new URL(origin).host;
    const fwd = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    if (host === req.headers.host || host === fwd || host === new URL(config.baseUrl).host) return next();
  } catch {}
  res.status(403).json({ error: 'בקשה מאתר חיצוני נדחתה' });
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    hasAccess: Boolean(u.has_access),
    isAdmin: Boolean(u.is_admin),
    trialUsed: u.trial_used,
    niche: u.niche,
    phone: u.phone || '',
    createdAt: u.created_at,
  };
}
