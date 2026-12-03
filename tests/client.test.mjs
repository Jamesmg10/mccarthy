import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import '../core.js';
import '../second-mind.js';
import '../import.js';
import '../account.js';
const I = globalThis.HiveMindImport, A = globalThis.HiveMindAccount;
let n = 0; const id = () => `id${++n}`;

test('bookmark export keeps links, dates and folder names as collections', () => {
  const html = `<DL><p><DT><H3>Toolbar</H3><DL><p><DT><H3>Climate</H3><DL><p>
    <DT><A HREF="https://a.org/x" ADD_DATE="1760000000">Solar &amp; wind</A>
    </DL><p><DT><A HREF="https://b.org/">Top level</A></DL><p></DL>`;
  const items = I.parseBookmarksHtml(html);
  assert.deepEqual(items.map(i => [i.url, i.title, i.project]), [['https://a.org/x', 'Solar & wind', 'Climate'], ['https://b.org/', 'Top level', 'Toolbar']]);
  assert.ok(items[0].createdAt.startsWith('2025-'));
});
test('CSV import handles quotes, headers and header-less files', () => {
  const rows = I.parseCsv('Title,URL,Notes,Folder,Tags\n"Hello, world",https://a.org,"said ""hi""",Misc,x;y\n');
  assert.equal(rows[0].title, 'Hello, world'); assert.equal(rows[0].whySaved, 'said "hi"');
  assert.deepEqual(rows[0].tags, ['x', 'y']);
  assert.equal(I.parseCsv('https://c.org,Name,Why,Proj')[0].project, 'Proj');
});
test('imports skip invalid and duplicate links and never need a note', () => {
  const existing = [{ id: 'old', url: 'https://a.org/', title: 'A', whySaved: 'n' }];
  const { records, skipped } = I.toRecords([{ url: 'https://a.org' }, { url: 'javascript:alert(1)' }, { url: 'https://b.org/p', title: 'x'.repeat(500) }, { url: 'https://b.org/p' }], existing, { id });
  assert.equal(records.length, 1); assert.deepEqual(skipped, { invalid: 1, duplicate: 2, full: 0 });
  assert.equal(records[0].title.length, 240); assert.match(records[0].whySaved, /^Imported from import/);
  assert.equal(globalThis.HiveMindCore.recordIssue(records[0]), '');
});
test('the bundled sample library imports cleanly with real variety', async () => {
  const sample = I.parseJson(await readFile(new URL('../sample-library.json', import.meta.url), 'utf8'));
  const { records, skipped } = I.toRecords(sample, [], { id });
  assert.equal(records.length, 36); assert.equal(skipped.invalid + skipped.duplicate, 0);
  assert.equal(new Set(records.map(r => r.project)).size, 6);
  assert.ok(records.every(r => r.tags?.length && !globalThis.HiveMindCore.recordIssue(r)));
});
test('format detection picks the right parser', () => {
  assert.equal(I.parseAny('x.txt', 'see https://a.org/one, and https://b.org/two.').items.length, 2);
  assert.equal(I.parseAny('x.html', '<DL><DT><A HREF="https://a.org">A</A></DL>').kind, 'bookmarks');
  assert.throws(() => I.parseJson('{"nope":1}'));
});
test('logging in merges guest bookmarks into the account without duplicates or losing edits', () => {
  const server = [{ id: 's1', url: 'https://a.org', title: 'Old', createdAt: '2026-01-01' }, { id: 's2', url: 'https://b.org', createdAt: '2026-01-02' }];
  const guest = [{ id: 'g1', url: 'https://a.org', title: 'Dup url', createdAt: '2026-02-01' }, { id: 'g2', url: 'https://c.org', createdAt: '2026-02-02' },
    { id: 's1', url: 'https://a.org', title: 'Edited', createdAt: '2026-01-01', updatedAt: '2026-03-01' }];
  const merged = A.mergeRecords(server, guest, { byUrl: true });
  assert.deepEqual(merged.map(r => r.id), ['s1', 's2', 'g2']);
  assert.equal(merged[0].title, 'Edited');
  assert.equal(A.mergeRecords([{ id: 'x', title: 'Newer', createdAt: '2026-05-01' }], [{ id: 'x', title: 'Older', createdAt: '2026-01-01' }])[0].title, 'Newer');
});
