import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler as createAuth } from '../netlify/functions/auth.mjs';
import { createHandler as createLibrary } from '../netlify/functions/library.mjs';
import { createMemoryStore } from '../netlify/lib/store.mjs';
import { createToken, readToken } from '../netlify/lib/session.mjs';

const env = { SESSION_SECRET: 's'.repeat(40) };
const ORIGIN = 'https://hive.example';
function setup() {
  const store = createMemoryStore();
  return { store, auth: createAuth({ env, store }), library: createLibrary({ env, store }) };
}
const post = (path, body, cookie, method = 'POST') => new Request(`${ORIGIN}${path}`, { method,
  headers: { 'content-type': 'application/json', origin: ORIGIN, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const cookieOf = response => response.headers.get('set-cookie').split(';')[0];
const record = (id, extra = {}) => ({ id, url: `https://example.org/${id}`, title: `Source ${id}`, whySaved: 'Because it matters', project: 'P', createdAt: '2026-11-01T00:00:00Z', ...extra });
async function signup(ctx, email = 'a@example.com') {
  const response = await ctx.auth(post('/api/auth/signup', { email, password: 'correct horse' }));
  return { response, cookie: cookieOf(response) };
}

test('signup sets an HttpOnly signed cookie and never returns credentials', async () => {
  const ctx = setup(); const { response } = await signup(ctx);
  assert.equal(response.status, 201);
  const header = response.headers.get('set-cookie');
  assert.match(header, /HttpOnly/); assert.match(header, /Secure/); assert.match(header, /SameSite=Strict/);
  const body = await response.json();
  assert.deepEqual(Object.keys(body.user).sort(), ['email', 'id', 'tourPending']);
});
test('duplicate signup, wrong password and unknown email are rejected without detail', async () => {
  const ctx = setup(); await signup(ctx);
  assert.equal((await ctx.auth(post('/api/auth/signup', { email: 'A@example.com', password: 'another pass' }))).status, 409);
  const wrong = await ctx.auth(post('/api/auth/login', { email: 'a@example.com', password: 'wrong password' }));
  const unknown = await ctx.auth(post('/api/auth/login', { email: 'nobody@example.com', password: 'wrong password' }));
  assert.equal(wrong.status, 401); assert.deepEqual(await wrong.json(), await unknown.json());
  assert.equal((await ctx.auth(post('/api/auth/signup', { email: 'bad', password: 'long enough pw' }))).status, 400);
  assert.equal((await ctx.auth(post('/api/auth/signup', { email: 'b@example.com', password: 'short' }))).status, 400);
});
test('bookmarks persist after logout and login, and stay private per user', async () => {
  const ctx = setup(); const first = await signup(ctx);
  let saved = await ctx.library(post('/api/library', { baseRevision: 0, records: [record('one'), record('two')] }, first.cookie, 'PUT'));
  assert.equal(saved.status, 200); assert.equal((await saved.json()).revision, 1);
  const out = await ctx.auth(post('/api/auth/logout', {}, first.cookie));
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await ctx.library(new Request(`${ORIGIN}/api/library`))).status, 401);
  const login = await ctx.auth(post('/api/auth/login', { email: 'a@example.com', password: 'correct horse' }));
  const again = await ctx.library(new Request(`${ORIGIN}/api/library`, { headers: { cookie: cookieOf(login) } }));
  assert.deepEqual((await again.json()).records.map(r => r.id), ['one', 'two']);
  const other = await signup(ctx, 'b@example.com');
  const theirs = await ctx.library(new Request(`${ORIGIN}/api/library`, { headers: { cookie: other.cookie } }));
  assert.deepEqual((await theirs.json()).records, []);
});
test('stale revisions are rejected with the current library, and bad records are refused', async () => {
  const ctx = setup(); const { cookie } = await signup(ctx);
  await ctx.library(post('/api/library', { baseRevision: 0, records: [record('one')] }, cookie, 'PUT'));
  const stale = await ctx.library(post('/api/library', { baseRevision: 0, records: [record('x')] }, cookie, 'PUT'));
  assert.equal(stale.status, 409); assert.equal((await stale.json()).library.records[0].id, 'one');
  for (const bad of [record('a', { url: 'javascript:alert(1)' }), record('a', { whySaved: '  ' }), record('a', { title: 't'.repeat(241) })]) {
    assert.equal((await ctx.library(post('/api/library', { baseRevision: 1, records: [bad] }, cookie, 'PUT'))).status, 400);
  }
  assert.equal((await ctx.library(post('/api/library', { baseRevision: 1, records: [record('a'), record('a')] }, cookie, 'PUT'))).status, 400);
});
test('cross-site writes and forged or expired cookies are rejected', async () => {
  const ctx = setup(); const { cookie } = await signup(ctx);
  const cross = new Request(`${ORIGIN}/api/library`, { method: 'PUT', headers: { origin: 'https://evil.example', cookie, 'content-type': 'application/json' }, body: JSON.stringify({ baseRevision: 0, records: [] }) });
  assert.equal((await ctx.library(cross)).status, 403);
  const forged = `hm_session=${createToken('someone', 'x'.repeat(40))}`;
  assert.equal((await ctx.library(new Request(`${ORIGIN}/api/library`, { headers: { cookie: forged } }))).status, 401);
  const token = createToken('u1', env.SESSION_SECRET, 0);
  assert.equal(readToken(token, env.SESSION_SECRET, 1000), 'u1');
  assert.equal(readToken(token, env.SESSION_SECRET, 1000 * 60 * 60 * 24 * 31), null);
  assert.equal(readToken(token.replace(/.$/, c => (c === 'a' ? 'b' : 'a')), env.SESSION_SECRET, 1000), null);
});
test('a storage failure returns a short message and never leaks internal details', async () => {
  const broken = { async read() { throw new Error('Netlify Blobs could not write (Token expired) at /var/task/secret/path.js'); }, async write() { throw new Error('boom'); }, async remove() {} };
  const handler = createAuth({ env, store: broken, mailer: { configured: false } });
  const res = await handler(post('/api/auth/login', { email: 'a@example.com', password: 'long enough pw' }));
  const text = await res.text();
  assert.equal(res.status, 500); assert.match(text, /Something went wrong/);
  assert.ok(!/Blobs|Token|\/var\/task|boom/.test(text));
  const lib = createLibrary({ env, store: broken });
  const cookie = `hm_session=${createToken('u1', env.SESSION_SECRET)}`;
  const got = await lib(new Request(`${ORIGIN}/api/library`, { headers: { cookie } }));
  assert.equal(got.status, 500); assert.ok(!/Blobs|Token|\/var\/task/.test(await got.text()));
});
test('a new account is offered the tour once, across logins, and older accounts never are', async () => {
  const ctx = setup(); const first = await signup(ctx);
  const me = async cookie => (await (await ctx.auth(new Request(`${ORIGIN}/api/auth/me`, { headers: { cookie } }))).json()).user;
  assert.equal((await me(first.cookie)).tourPending, true);
  const again = await ctx.auth(post('/api/auth/login', { email: 'a@example.com', password: 'correct horse' }));
  assert.equal((await again.json()).user.tourPending, true);
  assert.equal((await ctx.auth(post('/api/auth/tour', {}))).status, 401);
  assert.equal((await ctx.auth(post('/api/auth/tour', {}, first.cookie))).status, 200);
  assert.equal((await me(first.cookie)).tourPending, false);
  const later = await ctx.auth(post('/api/auth/login', { email: 'a@example.com', password: 'correct horse' }));
  assert.equal((await later.json()).user.tourPending, false);
  const legacy = await signup(ctx, 'old@example.com'), id = (await (await ctx.auth(new Request(`${ORIGIN}/api/auth/me`, { headers: { cookie: legacy.cookie } }))).json()).user.id;
  await ctx.store.write(`accounts/${id}`, { id, email: 'old@example.com' }, { etag: (await ctx.store.read(`accounts/${id}`)).etag });
  assert.equal((await me(legacy.cookie)).tourPending, false);
});
test('accounts report unavailable when no session secret is configured', async () => {
  const handler = createAuth({ env: {}, store: createMemoryStore() });
  assert.equal((await handler(post('/api/auth/signup', { email: 'a@example.com', password: 'long enough pw' }))).status, 503);
});
