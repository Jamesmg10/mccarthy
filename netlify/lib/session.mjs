/** Password hashing and signed session cookies. No third-party identity provider. */
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
export const COOKIE = 'hm_session';
export const SESSION_SECONDS = 60 * 60 * 24 * 30;
const KEY_LENGTH = 64;
const b64 = value => Buffer.from(value).toString('base64url');

export const normalizeEmail = value => String(value || '').trim().toLowerCase();
export const validEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export const emailKey = email => createHash('sha256').update(email).digest('hex');

export async function hashPassword(password, salt = randomBytes(16).toString('base64url')) {
  const derived = await scryptAsync(password, salt, KEY_LENGTH);
  return { salt, hash: derived.toString('base64url') };
}
export async function verifyPassword(password, salt, expected) {
  const derived = await scryptAsync(password, salt, KEY_LENGTH);
  const wanted = Buffer.from(expected, 'base64url');
  return wanted.length === derived.length && timingSafeEqual(derived, wanted);
}

const sign = (payload, secret) => createHmac('sha256', secret).update(payload).digest('base64url');
export function createToken(userId, secret, now = Date.now()) {
  const payload = b64(JSON.stringify({ uid: userId, exp: Math.floor(now / 1000) + SESSION_SECONDS }));
  return `${payload}.${sign(payload, secret)}`;
}
export function readToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || !secret) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload, secret)), given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof value.uid === 'string' && value.exp > now / 1000 ? value.uid : null;
  } catch { return null; }
}

export function cookieValue(request, name = COOKIE) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}
export const sessionCookie = token =>
  `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`;
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function json(status, value, headers = {}) {
  return new Response(JSON.stringify(value), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', ...headers
  }});
}

/** Turns an unexpected failure into a short JSON message; details go to the function log, never to the browser. */
export const guard = handler => async request => {
  try { return await handler(request); }
  catch (error) {
    console.error(JSON.stringify({ event: 'function_error', name: error?.name, message: String(error?.message).slice(0, 300) }));
    return json(500, { error: 'Something went wrong on our side. Please try again in a moment.' });
  }
};

/** State-changing requests must come from this site, which blocks cross-site form posts. */
export function sameOrigin(request, env = {}) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  return origin === new URL(request.url).origin || (!!env.ALLOWED_ORIGIN && origin === env.ALLOWED_ORIGIN);
}

export async function readJson(request, maxBytes = 65536) {
  const text = await request.text();
  if (Buffer.byteLength(text) > maxBytes) throw Object.assign(new Error('Request too large.'), { status: 413 });
  try { return JSON.parse(text || '{}'); }
  catch { throw Object.assign(new Error('Invalid JSON.'), { status: 400 }); }
}

/** Returns the signed-in user id, or null. */
export const currentUserId = (request, env) => readToken(cookieValue(request), env.SESSION_SECRET);
export const secretConfigured = env => typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= 32;
