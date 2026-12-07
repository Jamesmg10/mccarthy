/** Account endpoints: POST /api/auth/{signup,login,logout,verify,resend}, GET /api/auth/me.
    Email verification turns on automatically when an email provider is configured. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { defaultStore } from '../lib/store.mjs';
import { createMailer, verificationEmail } from '../lib/email.mjs';
import { clearCookie, createToken, currentUserId, emailKey, hashPassword, json, normalizeEmail, readJson,
  guard, sameOrigin, secretConfigured, sessionCookie, validEmail, verifyPassword } from '../lib/session.mjs';

const PASSWORD_MIN = 8, PASSWORD_MAX = 200;
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000, RESEND_COOLDOWN_MS = 60 * 1000, MAX_SENDS_PER_DAY = 5;
// Used to spend comparable time when an email is unknown.
const DUMMY = { salt: 'dummy-salt-value', hash: 'AAAA' };
const sha256 = value => createHash('sha256').update(value).digest('hex');

export function createHandler({ env = process.env, store = defaultStore(), now = () => new Date(), mailer = createMailer({ env }) } = {}) {
  const publicUser = user => ({ id: user.id, email: user.email });
  const verificationRequired = () => mailer.configured && env.REQUIRE_EMAIL_VERIFICATION !== 'false';
  const siteOrigin = request => (env.SITE_URL ? env.SITE_URL.replace(/\/+$/, '') : new URL(request.url).origin);
  const session = user => ({ 'Set-Cookie': sessionCookie(createToken(user.id, env.SESSION_SECRET)) });

  /** Replaces any earlier link with a fresh single-use one and emails it. Returns whether an email went out. */
  async function sendVerification(request, key, entry) {
    const t = now(), data = entry.data, day = 24 * 60 * 60 * 1000;
    const inWindow = data.verifyWindowStart && t - new Date(data.verifyWindowStart) < day;
    const windowStart = inWindow ? data.verifyWindowStart : t.toISOString(), sends = inWindow ? data.verifySends || 0 : 0;
    if (data.verifySentAt && t - new Date(data.verifySentAt) < RESEND_COOLDOWN_MS) return { sent: false, reason: 'cooldown' };
    if (sends >= MAX_SENDS_PER_DAY) return { sent: false, reason: 'limit' };
    const token = randomBytes(32).toString('base64url'), hash = sha256(token);
    await store.write(`verify/${hash}`, { key, userId: data.id, expires: t.getTime() + TOKEN_TTL_MS });
    const updated = { ...data, verifyHash: hash, verifySentAt: t.toISOString(), verifyWindowStart: windowStart, verifySends: sends + 1 };
    if (!(await store.write(`users/${key}`, updated, { etag: entry.etag }))) { await store.remove(`verify/${hash}`); return { sent: false, reason: 'conflict' }; }
    if (data.verifyHash) await store.remove(`verify/${data.verifyHash}`);
    try { await mailer.send({ to: data.email, ...verificationEmail(`${siteOrigin(request)}/#verify/${token}`) }); return { sent: true }; }
    catch { return { sent: false, reason: 'email' }; }
  }

  return guard(async function handler(request) {
    if (!secretConfigured(env)) return json(503, { error: 'Accounts are not configured on this site.' });
    const action = new URL(request.url).pathname.split('/').filter(Boolean).pop();
    if (action === 'me' && request.method === 'GET') {
      const id = currentUserId(request, env);
      const user = id && (await store.read(`accounts/${id}`))?.data;
      return json(200, { user: user ? publicUser(user) : null, verification: verificationRequired() });
    }
    if (request.method !== 'POST') return json(405, { error: 'POST required.' });
    if (!sameOrigin(request, env)) return json(403, { error: 'Origin not allowed.' });
    if (action === 'logout') return json(200, { ok: true }, { 'Set-Cookie': clearCookie() });
    if (!['signup', 'login', 'verify', 'resend'].includes(action)) return json(404, { error: 'Unknown account action.' });
    let body;
    try { body = await readJson(request, 4096); }
    catch (error) { return json(error.status || 400, { error: error.message }); }

    if (action === 'verify') {
      const token = typeof body.token === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(body.token) ? body.token : '';
      const invalid = () => json(400, { error: 'This confirmation link is invalid or has expired. Log in to request a new one.', code: 'invalid_token' });
      if (!token) return invalid();
      const hash = sha256(token), record = (await store.read(`verify/${hash}`))?.data;
      if (!record || record.expires < now().getTime()) { if (record) await store.remove(`verify/${hash}`); return invalid(); }
      const entry = await store.read(`users/${record.key}`);
      if (!entry || entry.data.id !== record.userId || entry.data.verifyHash !== hash) return invalid();
      const user = { ...entry.data, verified: true, verifyHash: null, verifiedAt: now().toISOString() };
      if (!(await store.write(`users/${record.key}`, user, { etag: entry.etag }))) return json(409, { error: 'Please try the link again.' });
      await store.remove(`verify/${hash}`);
      return json(200, { user: publicUser(user) }, session(user));
    }

    const email = normalizeEmail(body.email);
    if (!validEmail(email)) return json(400, { error: 'Enter a valid email address.' });
    const key = emailKey(email);
    if (action === 'resend') {
      // Same answer whether or not the address has an account, so this cannot be used to look people up.
      const entry = await store.read(`users/${key}`);
      if (entry && entry.data.verified === false && verificationRequired()) await sendVerification(request, key, entry);
      return json(200, { ok: true });
    }

    const password = body.password;
    if (typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      return json(400, { error: `Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters.` });
    }
    if (action === 'signup') {
      const { salt, hash } = await hashPassword(password);
      const user = { id: randomUUID(), email, salt, hash, createdAt: now().toISOString(), ...(verificationRequired() ? { verified: false } : {}) };
      if (!(await store.write(`users/${key}`, user, { isNew: true }))) {
        const existing = (await store.read(`users/${key}`))?.data;
        return json(409, { error: 'An account with that email already exists. Log in instead.', ...(existing?.verified === false && verificationRequired() ? { code: 'unverified' } : {}) });
      }
      await store.write(`accounts/${user.id}`, { id: user.id, email });
      if (!verificationRequired()) return json(201, { user: publicUser(user) }, session(user));
      const result = await sendVerification(request, key, await store.read(`users/${key}`));
      return json(201, { pendingVerification: true, email, emailSent: result.sent });
    }
    const found = (await store.read(`users/${key}`))?.data;
    const ok = await verifyPassword(password, (found || DUMMY).salt, (found || DUMMY).hash);
    if (!found || !ok) return json(401, { error: 'Email or password is incorrect.' });
    // Accounts made before verification existed have no flag and keep working.
    if (found.verified === false && verificationRequired()) {
      return json(403, { error: 'Please confirm your email first. Check your inbox for the link we sent.', code: 'unverified' });
    }
    return json(200, { user: publicUser(found) }, session(found));
  });
}
export default createHandler();
export const config = { path: '/api/auth/*', rateLimit: {
  action: 'rate_limit', windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain']
}};
