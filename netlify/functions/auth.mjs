/** Account endpoints: POST /api/auth/{signup,login,logout}, GET /api/auth/me. */
import { randomUUID } from 'node:crypto';
import { defaultStore } from '../lib/store.mjs';
import { clearCookie, createToken, currentUserId, emailKey, hashPassword, json, normalizeEmail, readJson,
  sameOrigin, secretConfigured, sessionCookie, validEmail, verifyPassword } from '../lib/session.mjs';

const PASSWORD_MIN = 8, PASSWORD_MAX = 200;
// Used to spend comparable time when an email is unknown.
const DUMMY = { salt: 'dummy-salt-value', hash: 'AAAA' };

export function createHandler({ env = process.env, store = defaultStore(), now = () => new Date() } = {}) {
  const publicUser = user => ({ id: user.id, email: user.email });
  return async function handler(request) {
    if (!secretConfigured(env)) return json(503, { error: 'Accounts are not configured on this site.' });
    const action = new URL(request.url).pathname.split('/').filter(Boolean).pop();
    if (action === 'me' && request.method === 'GET') {
      const id = currentUserId(request, env);
      const user = id && (await store.read(`accounts/${id}`))?.data;
      return json(200, { user: user ? publicUser(user) : null });
    }
    if (request.method !== 'POST') return json(405, { error: 'POST required.' });
    if (!sameOrigin(request, env)) return json(403, { error: 'Origin not allowed.' });
    if (action === 'logout') return json(200, { ok: true }, { 'Set-Cookie': clearCookie() });
    if (action !== 'signup' && action !== 'login') return json(404, { error: 'Unknown account action.' });
    let body;
    try { body = await readJson(request, 4096); }
    catch (error) { return json(error.status || 400, { error: error.message }); }
    const email = normalizeEmail(body.email), password = body.password;
    if (!validEmail(email)) return json(400, { error: 'Enter a valid email address.' });
    if (typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      return json(400, { error: `Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters.` });
    }
    const key = `users/${emailKey(email)}`;
    if (action === 'signup') {
      const { salt, hash } = await hashPassword(password);
      const user = { id: randomUUID(), email, salt, hash, createdAt: now().toISOString() };
      if (!(await store.write(key, user, { isNew: true }))) return json(409, { error: 'An account with that email already exists. Log in instead.' });
      await store.write(`accounts/${user.id}`, { id: user.id, email });
      return json(201, { user: publicUser(user) }, { 'Set-Cookie': sessionCookie(createToken(user.id, env.SESSION_SECRET)) });
    }
    const found = (await store.read(key))?.data;
    const ok = await verifyPassword(password, (found || DUMMY).salt, (found || DUMMY).hash);
    if (!found || !ok) return json(401, { error: 'Email or password is incorrect.' });
    return json(200, { user: publicUser(found) }, { 'Set-Cookie': sessionCookie(createToken(found.id, env.SESSION_SECRET)) });
  };
}
export default createHandler();
export const config = { path: '/api/auth/*', rateLimit: {
  action: 'rate_limit', windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain']
}};
