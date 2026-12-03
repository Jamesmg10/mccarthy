import test from 'node:test';
import assert from 'node:assert/strict';
import '../core.js';
import '../research.js';
import { createHandler as createAuth } from '../netlify/functions/auth.mjs';
import { createHandler as createLibrary } from '../netlify/functions/library.mjs';
import { createMemoryStore } from '../netlify/lib/store.mjs';
const R = globalThis.HiveMindResearch;
const at = (n) => ({ now: `2026-12-0${n}T00:00:00Z` });
const record = (id, title, note, project = '') => ({ id, url: `https://example.org/${id}`, title, whySaved: note, project, createdAt: '2026-11-01T00:00:00Z' });

function build() {
  let { doc, id: p } = R.addProject(R.empty(), { name: 'Urban heat thesis', goal: 'How cities can cool neighborhoods' }, { ...at(1), id: 'p1' });
  ({ doc } = R.addArea(doc, 'p1', 'Green infrastructure', { ...at(1), id: 'a1' }));
  return doc;
}
test('projects, areas and resources build up one step at a time', () => {
  let doc = build();
  assert.deepEqual(R.counts(doc), { projects: 1, areas: 1, resources: 0, archived: 0 });
  ({ doc } = R.addResources(doc, 'p1', 'a1', ['r1', 'r2', 'r1'], at(2)));
  assert.equal(doc.projects[0].areas[0].resources.length, 2);
  doc = R.setArchived(doc, 'p1', 'a1', ['r2'], true, at(3));
  assert.deepEqual(R.counts(doc), { projects: 1, areas: 1, resources: 1, archived: 1 });
  assert.equal(R.placements(doc, 'r2')[0].archived, true);
  doc = R.setArchived(doc, 'p1', 'a1', ['r2'], false, at(4));
  assert.equal(R.counts(doc).archived, 0);
  assert.equal(R.counts(R.removeResources(doc, 'p1', 'a1', ['r1'])).resources, 1);
  assert.equal(R.deleteArea(doc, 'p1', 'a1').projects[0].areas.length, 0);
  assert.equal(R.deleteProject(doc, 'p1').projects.length, 0);
});
test('names are validated and duplicates are refused without changing anything', () => {
  const doc = build(), before = JSON.stringify(doc);
  assert.throws(() => R.addProject(doc, { name: '   ' }), /Enter a project name/);
  assert.throws(() => R.addProject(doc, { name: 'urban HEAT thesis' }), /already have/);
  assert.throws(() => R.addProject(doc, { name: 'x'.repeat(101) }), /100 characters/);
  assert.throws(() => R.addArea(doc, 'p1', 'green infrastructure'), /already has/);
  assert.throws(() => R.addArea(doc, 'missing', 'Anything'), /no longer exists/);
  assert.equal(JSON.stringify(doc), before);
});
test('suggestions use the area, project and goal words, and skip bookmarks already gathered', () => {
  let doc = build();
  const records = [record('r1', 'Green infrastructure', 'Trees and parks cool cities'), record('r2', 'Tomatoes', 'Growing tomatoes'), record('r3', 'Heat islands', 'Neighborhoods run hotter', 'Urban heat')];
  const first = R.suggest(records, doc.projects[0], doc.projects[0].areas[0]).map(s => s.record.id);
  assert.ok(first.includes('r1') && first.includes('r3') && !first.includes('r2'));
  ({ doc } = R.addResources(doc, 'p1', 'a1', ['r1']));
  assert.ok(!R.suggest(records, doc.projects[0], doc.projects[0].areas[0]).some(s => s.record.id === 'r1'));
});
test('storage rejects corrupt data instead of replacing it', () => {
  const store = { v: '{', getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  assert.throws(() => R.read(store), /could not be read/);
  assert.equal(store.v, '{');
  const ok = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  R.write(ok, build()); assert.equal(R.read(ok).doc.projects[0].name, 'Urban heat thesis');
});
test('merging two devices keeps both sides and the later archive decision', () => {
  let server = build(); ({ doc: server } = R.addResources(server, 'p1', 'a1', ['r1'], at(2)));
  let local = build(); ({ doc: local } = R.addResources(local, 'p1', 'a1', ['r1', 'r2'], at(2)));
  local = R.setArchived(local, 'p1', 'a1', ['r1'], true, at(5));
  ({ doc: local } = R.addArea(local, 'p1', 'Policy', { ...at(3), id: 'a2' }));
  const merged = R.merge(server, local);
  assert.deepEqual(merged.projects[0].areas.map(a => a.id), ['a1', 'a2']);
  const resources = merged.projects[0].areas[0].resources;
  assert.deepEqual(resources.map(r => r.recordId).sort(), ['r1', 'r2']);
  assert.equal(resources.find(r => r.recordId === 'r1').archived, true);
  assert.deepEqual(R.merge(null, server).projects.length, 1);
});

const ORIGIN = 'https://hive.example', env = { SESSION_SECRET: 's'.repeat(40) };
const send = (path, body, cookie, method = 'POST') => new Request(`${ORIGIN}${path}`, { method, headers: { 'content-type': 'application/json', origin: ORIGIN, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
test('research persists across logout and login, validates input, and is not erased by older clients', async () => {
  const store = createMemoryStore(), auth = createAuth({ env, store }), library = createLibrary({ env, store });
  const up = await auth(send('/api/auth/signup', { email: 'r@example.com', password: 'research pass 1' }));
  const cookie = up.headers.get('set-cookie').split(';')[0];
  const doc = build();
  const saved = await library(send('/api/library', { baseRevision: 0, records: [record('r1', 'A', 'note')], research: doc }, cookie, 'PUT'));
  assert.equal(saved.status, 200);
  await auth(send('/api/auth/logout', {}, cookie));
  const login = await auth(send('/api/auth/login', { email: 'r@example.com', password: 'research pass 1' }));
  const again = await library(new Request(`${ORIGIN}/api/library`, { headers: { cookie: login.headers.get('set-cookie').split(';')[0] } }));
  const body = await again.json();
  assert.equal(body.research.projects[0].areas[0].name, 'Green infrastructure');
  const c2 = login.headers.get('set-cookie').split(';')[0];
  const older = await library(send('/api/library', { baseRevision: body.revision, records: body.records }, c2, 'PUT'));
  assert.equal((await older.json()).research.projects.length, 1);
  const bad = await library(send('/api/library', { baseRevision: 2, records: [], research: { version: 1, projects: [{ id: 'x', name: 'n'.repeat(101), areas: [] }] } }, c2, 'PUT'));
  assert.equal(bad.status, 400);
});
