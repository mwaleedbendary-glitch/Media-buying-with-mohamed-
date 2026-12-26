import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { HttpError } from './http.js';

export const COOKIE = 'mb_token';
const TOKEN_TTL_SECONDS = 7 * 24 * 3600;

// Secret comes from JWT_SECRET. If unset (local dev only) a random secret is generated once and
// persisted outside version control. In production an explicit secret is required.
export function loadJwtSecret(dataDir) {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set in production');
  }
  const file = path.join(dataDir, '.jwt_secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  fs.mkdirSync(dataDir, { recursive: true });
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

export function signToken(secret, user) {
  return jwt.sign({ sub: user.id }, secret, { expiresIn: TOKEN_TTL_SECONDS });
}

export function setAuthCookie(res, token) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : process.env.NODE_ENV === 'production',
    maxAge: TOKEN_TTL_SECONDS * 1000,
    path: '/',
  });
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

// Middleware: attaches req.user ({id,email,name,locale,theme}) or responds 401.
export function requireAuth(db, secret) {
  const find = db.prepare('SELECT id, email, name, locale, theme FROM users WHERE id = ?');
  return (req, _res, next) => {
    const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null;
    const token = readCookie(req, COOKIE) || bearer;
    if (!token) return next(new HttpError(401, 'Authentication required'));
    try {
      const payload = jwt.verify(token, secret);
      const user = find.get(payload.sub);
      if (!user) return next(new HttpError(401, 'Authentication required'));
      req.user = user;
      next();
    } catch {
      next(new HttpError(401, 'Session expired or invalid'));
    }
  };
}

// Simple in-memory limiter for failed logins: 8 failures / 15 min per ip+email.
export function createLoginLimiter({ max = 8, windowMs = 15 * 60 * 1000 } = {}) {
  const hits = new Map();
  const key = (req, email) => `${req.ip}|${String(email).toLowerCase()}`;
  return {
    check(req, email) {
      const k = key(req, email);
      const now = Date.now();
      const list = (hits.get(k) || []).filter((t) => now - t < windowMs);
      hits.set(k, list);
      if (list.length >= max) throw new HttpError(429, 'Too many failed attempts. Try again later.');
    },
    fail(req, email) {
      const k = key(req, email);
      hits.set(k, [...(hits.get(k) || []), Date.now()]);
    },
    reset(req, email) { hits.delete(key(req, email)); },
  };
}
