import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler as createAuth } from '../netlify/functions/auth.mjs';
import { createHandler as createLibrary } from '../netlify/functions/library.mjs';
import { createMailer, verificationEmail } from '../netlify/lib/email.mjs';
import { createMemoryStore } from '../netlify/lib/store.mjs';

const ORIGIN = 'https://hive.example', env = { SESSION_SECRET: 's'.repeat(40) };
const post = (path, body, cookie) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
function setup(extra = {}) {
  const store = createMemoryStore(), sent = [], clock = { t: Date.parse('2026-12-06T12:00:00Z') };
  const mailer = { configured: true, provider: 'fake', async send(message) { if (extra.failEmail) throw new Error('down'); sent.push(message); } };
  const auth = createAuth({ env: { ...env, ...extra.env }, store, mailer: extra.mailer || mailer, now: () => new Date(clock.t) });
  const tokenFrom = message => message.text.match(/#verify\/([A-Za-z0-9_-]+)/)[1];
  return { store, sent, clock, auth, tokenFrom, library: createLibrary({ env, store }) };
}
const signup = (ctx, email = 'new@example.com') => ctx.auth(post('/api/auth/signup', { email, password: 'long enough pass' }));
const login = (ctx, email = 'new@example.com') => ctx.auth(post('/api/auth/login', { email, password: 'long enough pass' }));

test('signup sends a confirmation email and does not log the user in', async () => {
  const ctx = setup(); const res = await signup(ctx), body = await res.json();
  assert.equal(res.status, 201); assert.equal(body.pendingVerification, true); assert.equal(body.emailSent, true);
  assert.equal(res.headers.get('set-cookie'), null); assert.equal(body.user, undefined);
  assert.equal(ctx.sent.length, 1); assert.equal(ctx.sent[0].to, 'new@example.com');
  assert.match(ctx.sent[0].text, /^.*https:\/\/hive\.example\/#verify\//m);
  const blocked = await login(ctx);
  assert.equal(blocked.status, 403); assert.equal((await blocked.json()).code, 'unverified');
});
test('the emailed link confirms the account once, signs the user in, and then login works', async () => {
  const ctx = setup(); await signup(ctx); const token = ctx.tokenFrom(ctx.sent[0]);
  const ok = await ctx.auth(post('/api/auth/verify', { token }));
  assert.equal(ok.status, 200); assert.match(ok.headers.get('set-cookie'), /hm_session=/); assert.equal((await ok.json()).user.email, 'new@example.com');
  assert.equal((await ctx.auth(post('/api/auth/verify', { token }))).status, 400);
  assert.equal((await login(ctx)).status, 200);
});
test('expired, forged and malformed links are rejected', async () => {
  const ctx = setup(); await signup(ctx); const token = ctx.tokenFrom(ctx.sent[0]);
  for (const bad of ['', 'short', 'x'.repeat(43), 123, null, token + '!']) assert.equal((await ctx.auth(post('/api/auth/verify', { token: bad }))).status, 400);
  ctx.clock.t += 25 * 60 * 60 * 1000;
  assert.equal((await ctx.auth(post('/api/auth/verify', { token }))).status, 400);
  assert.equal((await login(ctx)).status, 403);
});
test('resending replaces the old link, respects the cooldown, and never reveals whether an email has an account', async () => {
  const ctx = setup(); await signup(ctx); const first = ctx.tokenFrom(ctx.sent[0]);
  const tooSoon = await ctx.auth(post('/api/auth/resend', { email: 'new@example.com' }));
  assert.equal(tooSoon.status, 200); assert.equal(ctx.sent.length, 1);
  ctx.clock.t += 61 * 1000;
  await ctx.auth(post('/api/auth/resend', { email: 'new@example.com' }));
  assert.equal(ctx.sent.length, 2); const second = ctx.tokenFrom(ctx.sent[1]); assert.notEqual(first, second);
  assert.equal((await ctx.auth(post('/api/auth/verify', { token: first }))).status, 400);
  const unknown = await ctx.auth(post('/api/auth/resend', { email: 'nobody@example.com' }));
  assert.equal(unknown.status, 200); assert.deepEqual(await unknown.json(), { ok: true }); assert.equal(ctx.sent.length, 2);
  assert.equal((await ctx.auth(post('/api/auth/verify', { token: second }))).status, 200);
  ctx.clock.t += 61 * 1000; await ctx.auth(post('/api/auth/resend', { email: 'new@example.com' }));
  assert.equal(ctx.sent.length, 2);
});
test('resend is capped per day', async () => {
  const ctx = setup(); await signup(ctx);
  for (let i = 0; i < 8; i++) { ctx.clock.t += 61 * 1000; await ctx.auth(post('/api/auth/resend', { email: 'new@example.com' })); }
  assert.equal(ctx.sent.length, 5);
});
test('signing up again with an unverified email points the user to resend, and a failed email can be retried', async () => {
  const ctx = setup({ failEmail: true }); const res = await signup(ctx), body = await res.json();
  assert.equal(res.status, 201); assert.equal(body.emailSent, false);
  const again = await signup(ctx); assert.equal(again.status, 409); assert.equal((await again.json()).code, 'unverified');
});
test('without an email provider, signup logs in immediately and verification is reported off', async () => {
  const ctx = setup({ mailer: { configured: false } }); const res = await signup(ctx);
  assert.equal(res.status, 201); assert.match(res.headers.get('set-cookie'), /hm_session=/);
  assert.equal((await (await ctx.auth(new Request(`${ORIGIN}/api/auth/me`))).json()).verification, false);
  const on = setup(); assert.equal((await (await on.auth(new Request(`${ORIGIN}/api/auth/me`))).json()).verification, true);
});
test('REQUIRE_EMAIL_VERIFICATION=false turns it off, and older accounts without the flag still log in', async () => {
  const off = setup({ env: { REQUIRE_EMAIL_VERIFICATION: 'false' } });
  assert.match((await signup(off)).headers.get('set-cookie'), /hm_session=/);
  const ctx = setup(); await signup(ctx, 'old@example.com');
  const { emailKey } = await import('../netlify/lib/session.mjs');
  const entry = await ctx.store.read(`users/${emailKey('old@example.com')}`); delete entry.data.verified;
  await ctx.store.write(`users/${emailKey('old@example.com')}`, entry.data, { etag: entry.etag });
  assert.equal((await login(ctx, 'old@example.com')).status, 200);
});
test('a verified user can use their library right away', async () => {
  const ctx = setup(); await signup(ctx);
  const ok = await ctx.auth(post('/api/auth/verify', { token: ctx.tokenFrom(ctx.sent[0]) }));
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  const saved = await ctx.library(new Request(`${ORIGIN}/api/library`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie }, body: JSON.stringify({ baseRevision: 0, records: [] }) }));
  assert.equal(saved.status, 200);
});

test('email providers get correctly shaped requests and errors never leak provider details', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return new Response('secret provider text', { status: calls.length > 2 ? 401 : 200 }); };
  const message = { to: 'a@example.com', ...verificationEmail('https://hive.example/#verify/abc') };
  const resend = createMailer({ env: { EMAIL_FROM: 'HiveMind <hello@hive.example>', RESEND_API_KEY: 'rk' }, fetchImpl });
  assert.equal(resend.provider, 'resend'); await resend.send(message);
  assert.equal(calls[0].url, 'https://api.resend.com/emails'); assert.equal(calls[0].init.headers.Authorization, 'Bearer rk'); assert.deepEqual(calls[0].body.to, ['a@example.com']);
  const brevo = createMailer({ env: { EMAIL_FROM: 'HiveMind <hello@hive.example>', BREVO_API_KEY: 'bk' }, fetchImpl });
  assert.equal(brevo.provider, 'brevo'); await brevo.send(message);
  assert.equal(calls[1].url, 'https://api.brevo.com/v3/smtp/email'); assert.equal(calls[1].init.headers['api-key'], 'bk');
  assert.deepEqual(calls[1].body.sender, { name: 'HiveMind', email: 'hello@hive.example' }); assert.equal(calls[1].body.to[0].email, 'a@example.com');
  await assert.rejects(brevo.send(message), error => !/secret provider text|bk/.test(error.message));
  assert.equal(createMailer({ env: { RESEND_API_KEY: 'rk' } }).configured, false);
  assert.match(message.html, /href="https:\/\/hive\.example\/#verify\/abc"/);
});
