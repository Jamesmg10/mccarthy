import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHandler as createAi, embedText } from '../netlify/functions/ai.mjs';
import { createMemoryStore } from '../netlify/lib/store.mjs';
import { createToken } from '../netlify/lib/session.mjs';
import { extractPage, isBlockedAddress, safeGet } from '../netlify/lib/page.mjs';

const env = { SESSION_SECRET: 's'.repeat(40), OPENAI_API_KEY: 'not-a-real-key', AI_DAILY_TOKENS: '1000' };
const ORIGIN = 'https://hive.example';
const records = [
  { id: 'a', url: 'https://x.org/a', title: 'Interview coding', whySaved: 'Ways to code interviews', project: 'Methods', createdAt: '2026-11-03' },
  { id: 'b', url: 'https://x.org/b', title: 'Tomatoes', whySaved: 'Growing tomatoes', project: 'Garden', createdAt: '2026-11-02' },
  { id: 'c', url: 'https://x.org/c', title: 'Thematic analysis', whySaved: 'Coding qualitative data', project: 'Methods', createdAt: '2026-11-01' }
];
// Fake embeddings: coding topics point along x, garden along y.
const vectorFor = text => (/tomato|garden/i.test(text) ? [0, 1] : [1, /qualitative/i.test(text) ? .3 : 0]);
function fakeAi(log) {
  return { embedModel: 'fake-embed', chatModel: 'fake-chat',
    async embed(texts) { log.push(['embed', texts.length]); return { vectors: texts.map(vectorFor), tokens: 10 }; },
    async chat(messages, options) { log.push(['chat', messages, options]);
      return { content: options.json ? JSON.stringify({ title: 'T', summary: 'Sum', tags: ['One', 'two'], collection: 'Methods', whySaved: 'Useful.' }) : 'Use [S1] for that.', tokens: 20 }; } };
}
async function setup(overrides = {}) {
  const store = createMemoryStore(), log = [];
  const uid = 'user-1';
  await store.write(`library/${uid}`, { revision: 1, records });
  const handler = createAi({ env: { ...env, ...overrides.env }, store, ai: fakeAi(log), getPage: overrides.getPage });
  const cookie = `hm_session=${createToken(uid, env.SESSION_SECRET)}`;
  const call = (path, body, method = body ? 'POST' : 'GET') => handler(new Request(`${ORIGIN}/api/ai/${path}`, { method,
    headers: { origin: ORIGIN, cookie, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  return { store, log, handler, call, uid };
}

test('AI endpoints require a signed-in user and an enabled provider', async () => {
  const { handler } = await setup();
  assert.equal((await handler(new Request(`${ORIGIN}/api/ai/links`))).status, 401);
  const off = createAi({ env: {}, store: createMemoryStore() });
  assert.equal((await off(new Request(`${ORIGIN}/api/ai/links`))).status, 503);
});
test('search needs no access code, ranks by meaning and caches record embeddings', async () => {
  const { call, log } = await setup();
  const first = await (await call('search', { query: 'interview methods' })).json();
  assert.deepEqual(first.matches.map(m => m.id), ['a', 'c']);
  await call('search', { query: 'qualitative coding' });
  assert.deepEqual(log.filter(([kind]) => kind === 'embed').map(entry => entry[1]), [3, 1, 1]);
});
test('links connect related sources only', async () => {
  const { call } = await setup();
  const { edges } = await (await call('links')).json();
  assert.equal(edges.length, 1); assert.deepEqual([edges[0].a, edges[0].b].sort(), ['a', 'c']);
});
test('chat answers from retrieved sources, reports citations and stores history', async () => {
  const { call, log } = await setup();
  const result = await (await call('chat', { message: 'How do I code interviews?' })).json();
  assert.match(result.answer, /\[S1\]/);
  assert.equal(result.sources[0].cited, true); assert.equal(result.sources[0].id, 'a');
  assert.ok(!result.sources.some(s => s.id === 'b'));
  const prompt = log.find(([kind]) => kind === 'chat')[1].map(m => m.content).join('\n');
  assert.ok(!prompt.includes('Tomatoes') && !prompt.includes('x.org'));
  const history = await (await call('chat')).json();
  assert.equal(history.messages.length, 2);
  assert.equal((await call('chat', null, 'DELETE')).status, 200);
  assert.deepEqual((await (await call('chat')).json()).messages, []);
});
test('chat can explain HiveMind, gets the app guide, and only allows known navigation targets', async () => {
  const { store, uid, log } = await setup();
  const ai = { embedModel: 'fake', chatModel: 'c', async embed(t) { return { vectors: t.map(() => [1, 0]), tokens: 1 }; },
    async chat(messages) { log.push(['chat', messages]); return { content: 'Click + Add bookmark and paste a link. [[go:add]] [[go:evil]] [[go:import]] [[go:add]]', tokens: 5 }; } };
  const guided = createAi({ env, store, ai });
  const cookie = `hm_session=${createToken(uid, env.SESSION_SECRET)}`;
  const res = await guided(new Request(`${ORIGIN}/api/ai/chat`, { method: 'POST', headers: { origin: ORIGIN, cookie }, body: JSON.stringify({ message: 'How do I add a bookmark?' }) }));
  const body = await res.json();
  assert.deepEqual(body.actions, [{ label: 'Add a bookmark', hash: '#save' }, { label: 'Import bookmarks', hash: '#import' }]);
  assert.ok(!body.answer.includes('[[') && body.answer.startsWith('Click + Add bookmark'));
  const system = log.find(([kind]) => kind === 'chat')[1][0].content;
  assert.match(system, /APP GUIDE/); assert.match(system, /How do I add a bookmark\?/);
  assert.match(system, /go:add|\[\[go:add\]\]/);
});
test('chat still answers when the library is empty, so new users can ask how to start', async () => {
  const store = createMemoryStore(), seen = [];
  const ai = { embedModel: 'fake', chatModel: 'c', async embed(t) { return { vectors: t.map(() => [1, 0]), tokens: 1 }; },
    async chat(messages) { seen.push(messages.at(-1).content); return { content: 'Start with + Add bookmark.', tokens: 2 }; } };
  const handler = createAi({ env, store, ai });
  const cookie = `hm_session=${createToken('empty-user', env.SESSION_SECRET)}`;
  const res = await handler(new Request(`${ORIGIN}/api/ai/chat`, { method: 'POST', headers: { origin: ORIGIN, cookie }, body: JSON.stringify({ message: 'What is this?' }) }));
  assert.equal(res.status, 200); assert.match(seen[0], /has not saved any bookmarks/);
  assert.deepEqual((await res.json()).sources, []);
});
test('connect explains related bookmarks, reuses saved reasons, and drops reasons when text changes', async () => {
  const { store, uid } = await setup(); const calls = [];
  const ai = { embedModel: 'fake-embed', chatModel: 'c', async embed(t) { return { vectors: t.map(vectorFor), tokens: 3 }; },
    async chat(messages, options) { calls.push(options); const ids = [...messages.at(-1).content.matchAll(/^id: (\S+)$/gm)].map(m => m[1]);
      return { content: JSON.stringify({ reasons: [...ids.map(id => ({ id, reason: `Both are about coding (${id}).` })), { id: 'not-a-candidate', reason: 'ignored' }] }), tokens: 9 }; } };
  const handler = createAi({ env, store, ai });
  const cookie = `hm_session=${createToken(uid, env.SESSION_SECRET)}`;
  const connect = id => handler(new Request(`${ORIGIN}/api/ai/connect`, { method: 'POST', headers: { origin: ORIGIN, cookie }, body: JSON.stringify({ id }) }));
  const first = await (await connect('a')).json();
  assert.deepEqual(first.connections.map(c => c.id), ['c']);
  assert.match(first.connections[0].reason, /Both are about coding \(c\)/);
  assert.equal(calls.length, 1); assert.equal(calls[0].json, true);
  await connect('a'); assert.equal(calls.length, 1);
  const lib = (await store.read(`library/${uid}`)).data;
  lib.records = lib.records.map(r => (r.id === 'c' ? { ...r, whySaved: 'Now a completely different note about coding qualitative data' } : r));
  await store.write(`library/${uid}`, lib);
  const edited = await (await connect('a')).json();
  assert.equal(calls.length, 2); assert.match(edited.connections[0].reason, /coding/);
  assert.equal((await connect('missing')).status, 404);
  const links = await (await handler(new Request(`${ORIGIN}/api/ai/links`, { headers: { cookie } }))).json();
  assert.match(links.edges[0].reason, /coding/);
});
test('connect still returns matches when the reason model fails or returns junk', async () => {
  const { store, uid } = await setup();
  const ai = { embedModel: 'fake-embed', chatModel: 'c', async embed(t) { return { vectors: t.map(vectorFor), tokens: 1 }; }, async chat() { return { content: 'not json', tokens: 1 }; } };
  const handler = createAi({ env, store, ai });
  const res = await handler(new Request(`${ORIGIN}/api/ai/connect`, { method: 'POST', headers: { origin: ORIGIN, cookie: `hm_session=${createToken(uid, env.SESSION_SECRET)}` }, body: JSON.stringify({ id: 'a' }) }));
  assert.equal(res.status, 200); const body = await res.json();
  assert.equal(body.connections[0].id, 'c'); assert.equal(body.connections[0].reason, '');
});
test('enrich returns an AI draft from page text and falls back when a page is unreadable', async () => {
  const page = { html: '<title>Hello</title><meta name="description" content="About things"><body><p>Body text</p></body>' };
  const good = await setup({ getPage: async () => page });
  const draft = await (await good.call('enrich', { url: 'https://example.org/x' })).json();
  assert.equal(draft.fetched, true); assert.deepEqual(draft.tags, ['one', 'two']); assert.equal(draft.collection, 'Methods');
  const bad = await setup({ getPage: async () => { throw new Error('blocked'); } });
  const fallback = await (await bad.call('enrich', { url: 'https://www.example.org/x' })).json();
  assert.equal(fallback.fetched, false); assert.equal(fallback.title, 'example.org');
  assert.equal((await bad.call('enrich', { url: 'javascript:alert(1)' })).status, 400);
});
test('daily token allowance and origin checks are enforced', async () => {
  const { call, store, uid } = await setup();
  await store.write(`usage/${uid}/${new Date().toISOString().slice(0, 10)}`, { tokens: 5000 });
  assert.equal((await call('search', { query: 'x' })).status, 429);
  const fresh = await setup();
  const cross = await fresh.handler(new Request(`${ORIGIN}/api/ai/search`, { method: 'POST', headers: { origin: 'https://evil.example', cookie: `hm_session=${createToken(fresh.uid, env.SESSION_SECRET)}` }, body: '{"query":"x"}' }));
  assert.equal(cross.status, 403);
});
test('embedding text uses the record fields the user can see', () => {
  assert.match(embedText({ ...records[0], ai: { summary: 'S', tags: ['t'] } }), /Summary: S\nTags: t/);
});
test('private and loopback addresses are blocked, including a real local server', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '172.20.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1', 'fe80::1']) assert.ok(isBlockedAddress(ip), ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.ok(!isBlockedAddress(ip), ip);
  const server = createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('secret'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(safeGet(`http://127.0.0.1:${server.address().port}/`));
    await assert.rejects(safeGet('http://localhost:80/'));
    await assert.rejects(safeGet('http://example.org:8080/'));
  } finally { server.close(); }
});
test('page extraction keeps readable text only', () => {
  const page = extractPage('<head><title>A &amp; B</title></head><script>evil()</script><meta property="og:description" content="Desc"><p>Hello   <b>world</b></p>');
  assert.equal(page.title, 'A & B'); assert.equal(page.text, 'Hello world'); assert.equal(page.description, 'Desc');
});
