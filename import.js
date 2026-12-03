/* Bring sources in without typing: browser bookmarks, CSV, JSON, URL lists, and a sample library. */
(function (root) {
  'use strict';
  const C = root.HiveMindCore, esc = C.escapeHTML;
  const MAX_LIBRARY = 1000;
  const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const decode = s => String(s).replace(/&(amp|lt|gt|quot|#39);/g, m => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[m]));
  const stripTags = s => decode(s.replace(/<[^>]*>/g, '')).trim();

  /** Netscape bookmark export (Chrome, Safari, Firefox, Edge). Folder names become collections. */
  function parseBookmarksHtml(html) {
    const items = [], stack = [];
    let pending = '';
    for (const match of html.matchAll(/<DL[^>]*>|<\/DL>|<H3[^>]*>([\s\S]*?)<\/H3>|<A\s[^>]*>[\s\S]*?<\/A>/gi)) {
      const token = match[0];
      if (/^<DL/i.test(token)) { stack.push(pending); pending = ''; }
      else if (/^<\/DL/i.test(token)) stack.pop();
      else if (/^<H3/i.test(token)) pending = stripTags(match[1]);
      else {
        const href = token.match(/HREF=["']([^"']*)["']/i)?.[1];
        const date = Number(token.match(/ADD_DATE=["'](\d+)["']/i)?.[1]);
        const folders = stack.filter(Boolean);
        if (href) items.push({ url: decode(href), title: stripTags(token), project: folders.at(-1) || '',
          createdAt: date > 0 ? new Date(date * 1000).toISOString() : '' });
      }
    }
    return items;
  }

  function parseCsvRows(text) {
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim()));
  }
  function parseCsv(text) {
    const rows = parseCsvRows(text.replace(/^\uFEFF/, ''));
    if (!rows.length) return [];
    const names = rows[0].map(c => c.trim().toLowerCase());
    const find = (...keys) => names.findIndex(n => keys.includes(n));
    const hasHeader = find('url', 'link', 'href', 'address') >= 0;
    const col = hasHeader ? { url: find('url', 'link', 'href', 'address'), title: find('title', 'name'),
      note: find('note', 'notes', 'why', 'whysaved', 'description', 'comment'), project: find('project', 'folder', 'collection', 'topic', 'category'),
      tags: find('tags', 'labels'), date: find('date', 'created', 'createdat', 'added') } : { url: 0, title: 1, note: 2, project: 3, tags: -1, date: -1 };
    return (hasHeader ? rows.slice(1) : rows).map(r => {
      const get = i => (i >= 0 ? (r[i] || '').trim() : '');
      return { url: get(col.url), title: get(col.title), whySaved: get(col.note), project: get(col.project),
        tags: get(col.tags).split(/[;|]/).map(t => t.trim()).filter(Boolean), createdAt: get(col.date) };
    });
  }
  function parseUrlList(text) {
    return [...text.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)].map(m => ({ url: m[0].replace(/[.,;]+$/, '') }));
  }
  function parseJson(text) {
    const value = JSON.parse(text), list = Array.isArray(value) ? value : value?.records;
    if (!Array.isArray(list)) throw new Error('JSON must be a list of sources or an object with a records list.');
    return list.filter(r => r && typeof r === 'object').map(r => ({ url: r.url, title: r.title, whySaved: r.whySaved ?? r.note,
      project: r.project, tags: Array.isArray(r.tags) ? r.tags.map(String) : [], createdAt: r.createdAt, secondMind: r.secondMind, ai: r.ai }));
  }
  function parseAny(name, text) {
    const lower = String(name).toLowerCase();
    if (lower.endsWith('.json')) return { kind: 'JSON', items: parseJson(text) };
    if (lower.endsWith('.csv')) return { kind: 'CSV', items: parseCsv(text) };
    if (/<DL|<A\s+HREF/i.test(text)) return { kind: 'bookmarks', items: parseBookmarksHtml(text) };
    if (/^\s*[\[{]/.test(text)) return { kind: 'JSON', items: parseJson(text) };
    return { kind: 'list of links', items: parseUrlList(text) };
  }

  /** Turns parsed rows into valid library records; reports what was skipped and why. */
  function toRecords(items, existing, { source = 'import', now = new Date().toISOString(), id = () => crypto.randomUUID() } = {}) {
    const urls = new Set(existing.map(r => r.url)), records = [];
    const skipped = { invalid: 0, duplicate: 0, full: 0 };
    for (const item of items) {
      const url = C.safeURL(String(item.url ?? '').trim());
      if (!url || url.length > 2000) { skipped.invalid++; continue; }
      if (urls.has(url)) { skipped.duplicate++; continue; }
      if (existing.length + records.length >= MAX_LIBRARY) { skipped.full++; continue; }
      urls.add(url);
      let host = 'Source'; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* keep default */ }
      const date = Date.parse(item.createdAt);
      const record = { id: id(), url, title: clip(item.title, 240) || host,
        whySaved: String(item.whySaved ?? '').trim().slice(0, 2000) || `Imported from ${source}. Add why it mattered when you revisit it.`,
        project: clip(item.project, 200), createdAt: Number.isNaN(date) ? now : new Date(date).toISOString() };
      const tags = (item.tags || []).map(t => clip(t, 40)).filter(Boolean).slice(0, 8);
      if (tags.length) record.tags = tags;
      if (item.secondMind && root.HiveMindSecondMind && !root.HiveMindSecondMind.issue(item.secondMind)) record.secondMind = item.secondMind;
      if (item.ai && typeof item.ai === 'object') record.ai = item.ai;
      records.push(record);
    }
    return { records, skipped };
  }
  const summary = (added, skipped) => `Added ${added} source${added === 1 ? '' : 's'}.` +
    ` Skipped ${skipped.duplicate} already saved, ${skipped.invalid} without a valid web link${skipped.full ? `, ${skipped.full} over the ${MAX_LIBRARY}-source limit` : ''}.`;

  async function loadSample(existing) {
    const response = await fetch('./sample-library.json');
    if (!response.ok) throw new Error('The sample library could not be loaded.');
    return toRecords(parseJson(await response.text()), existing, { source: 'the sample library' });
  }

  function mountImport({ root: host, snapshot, onDone }) {
    host.innerHTML = `<div class="page-head"><div><p class="eyebrow">YOUR RESEARCH WORKSPACE</p><h1>Import sources</h1><p>Bring in what you already have. Nothing to type: we only add new links and never change what you saved.</p></div></div>
      <section class="card import-card"><h2>Try it with a sample library</h2><p>36 research sources across six topics, ready to search, chat with and explore in the graph.</p>
      <div class="actions"><button type="button" id="load-sample">Load sample library</button><a class="button secondary" href="./sample-library.json" download="hivemind-sample-library.json">Download sample file</a></div></section>
      <section class="card import-card"><h2>Import a file</h2><p>Browser bookmarks export (.html), a CSV with a <code>url</code> column, a HiveMind JSON export, or any text file containing links.</p>
      <div class="field"><label for="import-file">Choose a file</label><input id="import-file" type="file" accept=".html,.htm,.csv,.json,.txt,.md"></div></section>
      <section class="card import-card"><h2>Paste links</h2><div class="field"><label for="import-text">One link per line, or paste a list from anywhere</label><textarea id="import-text" rows="5" placeholder="https://…"></textarea></div>
      <div class="actions"><button type="button" id="import-paste">Add links</button></div></section>
      <section class="card import-card"><h2>Your data</h2><p>Download everything you have saved as a JSON file you can re-import anywhere.</p><div class="actions"><button type="button" class="secondary" id="export-library">Download my library</button></div></section>
      <div id="import-status" role="status" aria-live="polite"></div>`;
    const status = host.querySelector('#import-status');
    const say = (text, error = false) => { status.innerHTML = `<p class="notice${error ? ' error' : ''}">${esc(text)}</p>`; };
    function commit(result) {
      if (!result.records.length) { say(summary(0, result.skipped), false); return; }
      try { C.writeLibrary(localStorage, [...snapshot.records, ...result.records], snapshot.raw); }
      catch (error) { say(error.message, true); return; }
      onDone(summary(result.records.length, result.skipped));
    }
    host.querySelector('#load-sample').addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      try { commit(await loadSample(snapshot.records)); } catch (error) { say(error.message, true); event.currentTarget.disabled = false; }
    });
    host.querySelector('#import-file').addEventListener('change', async event => {
      const file = event.target.files[0]; if (!file) return;
      if (file.size > 4 * 1024 * 1024) { say('That file is over 4 MB. Split it and import in parts.', true); return; }
      try { const parsed = parseAny(file.name, await file.text()); commit(toRecords(parsed.items, snapshot.records, { source: `your ${parsed.kind} file` })); }
      catch (error) { say(`That file could not be read: ${error.message}`, true); }
    });
    host.querySelector('#import-paste').addEventListener('click', () => {
      const text = host.querySelector('#import-text').value;
      if (!text.trim()) { say('Paste at least one link.', true); return; }
      commit(toRecords(parseUrlList(text), snapshot.records, { source: 'pasted links' }));
    });
    host.querySelector('#export-library').addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot.records, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = 'hivemind-library.json';
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    return () => {};
  }

  root.HiveMindImport = Object.freeze({ parseBookmarksHtml, parseCsv, parseUrlList, parseJson, parseAny, toRecords, loadSample, mountImport, summary });
})(globalThis);
