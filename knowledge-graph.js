/* Interactive knowledge graph. Links come from three visible sources, each styled differently:
   saved collections, shared tags, and AI-suggested similarity (signed-in users). Similarity is
   a suggestion to explore, never a claim that two articles agree. */
window.mountKnowledgeGraph = function ({ records, root }) {
  const C = window.HiveMindCore, esc = C.escapeHTML, S = window.HiveMindSecondMind, account = window.HiveMindAccount;
  const MAX_NODES = 400, W = 900, H = 600;
  const PALETTE = ['#2f7d6b', '#c0713b', '#4a6fa5', '#9b5fa0', '#b08a2e', '#5b8f3e', '#c2504f', '#3b8ea5', '#7a6c5d', '#8a5a44'];
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let moreOpen = false, grouping = 'project', includeArchived = false, filter = '', query = '', cutoff = 100;
  let view = window.innerWidth < 700 ? 'list' : 'graph', selectedId = null, disposed = false;
  const show = { collection: true, tag: true, ai: true };
  const ai = { state: account?.user ? 'loading' : 'off', edges: [] };
  let sim = null, model = null, viewBox = { x: 0, y: 0, w: W, h: H };

  const RS = window.HiveMindResearch;
  let research = { projects: [] };
  try { research = RS.read(localStorage).doc; } catch { /* unreadable research simply adds no groups */ }
  const tagsOf = r => [...new Set([...(r.tags || []), ...(r.ai?.tags || [])].map(t => String(t).trim().toLowerCase()).filter(Boolean))];
  function groupFor(r) {
    if (grouping === 'research') {
      const p = RS.placements(research, r.id).find(x => !x.archived);
      return p ? { key: p.project.id, id: 'research:' + p.project.id, label: p.project.name, kind: 'project' } : null;
    }
    if (grouping === 'para') { const g = S.group(r); return g ? { ...g, id: 'collection:' + g.key } : null; }
    return (r.project || '').trim() ? { key: r.project, id: 'project:' + r.project, label: r.project, kind: 'project' } : null;
  }
  const groupOptions = () => { const map = new Map(); for (const r of records) { const g = groupFor(r); if (g) map.set(g.key, g.label); } return [...map].sort((a, b) => a[1].localeCompare(b[1])); };
  const times = records.map(r => Date.parse(r.createdAt)).filter(Number.isFinite);
  const minTime = Math.min(...times), maxTime = Math.max(...times);
  const cutoffTime = () => (times.length ? minTime + (maxTime - minTime) * cutoff / 100 : Infinity);
  const byRecordId = new Map(records.map(r => [r.id, r]));
  const short = (value, max = 26) => (value.length > max ? value.slice(0, max - 1) + '…' : value);

  function visibleRecords() {
    const limit = cutoffTime();
    return records.filter(r => (includeArchived || S.bucket(r) !== 'archives') &&
      (!filter || (filter === 'u:' ? !groupFor(r) : groupFor(r)?.key === filter.slice(2))) &&
      (!Number.isFinite(Date.parse(r.createdAt)) || Date.parse(r.createdAt) <= limit));
  }

  function researchGraph(visible) {
    const nodes = [], edges = [], seen = new Set();
    for (const r of visible) {
      nodes.push({ id: `source:${r.id}`, kind: 'source', label: r.title, recordId: r.id });
      const g = groupFor(r); if (!g) continue;
      if (!seen.has(g.id)) { seen.add(g.id); nodes.push({ id: g.id, kind: 'project', label: g.label }); }
      edges.push({ from: `source:${r.id}`, to: g.id, kind: 'research_membership', evidence: { value: g.label } });
    }
    return { nodes, edges };
  }
  function buildModel() {
    const all = visibleRecords(), visible = all.slice(0, MAX_NODES);
    const base = grouping === 'para' ? S.buildGraph(visible) : grouping === 'research' ? researchGraph(visible) : C.buildGraph(visible);
    const nodes = base.nodes.map(n => ({ ...n })), byId = new Map(nodes.map(n => [n.id, n])), links = [], seen = new Map();
    const add = link => {
      const key = [link.a, link.b].sort().join('|') + link.kind, existing = seen.get(key);
      if (existing) { existing.label += `, ${link.tag}`; return; }
      seen.set(key, link); links.push(link);
    };
    if (show.collection) for (const e of base.edges) add({ a: e.from, b: e.to, kind: 'collection', label: `Saved in ${e.evidence.value}` });
    if (show.tag) {
      const byTag = new Map();
      for (const r of visible) for (const t of tagsOf(r)) { if (!byTag.has(t)) byTag.set(t, []); byTag.get(t).push(r.id); }
      for (const [tag, members] of byTag) {
        if (members.length < 2) continue;
        // Large tags would hairball, so they link as a chain rather than all pairs.
        for (let i = 0; i < members.length; i++) for (let j = i + 1; j < Math.min(members.length, members.length > 6 ? i + 2 : members.length); j++) {
          add({ a: `source:${members[i]}`, b: `source:${members[j]}`, kind: 'tag', label: `Shared tag: ${tag}`, tag });
        }
      }
    }
    if (show.ai && ai.state === 'ready') {
      for (const e of ai.edges) if (byId.has(`source:${e.a}`) && byId.has(`source:${e.b}`)) add({ a: `source:${e.a}`, b: `source:${e.b}`, kind: 'ai', score: e.score, label: e.reason ? `${e.reason} (AI-generated; similarity ${e.score})` : `AI-suggested similarity ${e.score}` });
    }
    const degree = new Map(nodes.map(n => [n.id, 0])), members = new Map();
    for (const l of links) { degree.set(l.a, degree.get(l.a) + 1); degree.set(l.b, degree.get(l.b) + 1); }
    for (const r of visible) { const id = groupFor(r)?.id; if (id) members.set(id, (members.get(id) || 0) + 1); }
    const ids = [...new Set(records.map(r => groupFor(r)?.id).filter(Boolean))].sort();
    const colorFor = id => { const i = ids.indexOf(id); return i < 0 ? '#8a948d' : PALETTE[i % PALETTE.length]; };
    for (const n of nodes) {
      const r = n.kind === 'source' ? byRecordId.get(n.recordId) : null;
      n.degree = degree.get(n.id);
      n.color = r ? colorFor(groupFor(r)?.id) : colorFor(n.id);
      n.r = r ? 7 + Math.min(n.degree, 8) * 1.1 : 17 + Math.sqrt(members.get(n.id) || 1) * 2.4;
    }
    return { nodes, byId, links, total: all.length, shown: visible.length };
  }

  /* ---------- force layout: repulsion, springs, gentle gravity ---------- */
  function seeded(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function startSim() {
    stopSim();
    const rand = seeded(model.nodes.length * 7919 + 13), index = new Map();
    const nodes = model.nodes.map((n, i) => { const a = rand() * Math.PI * 2, d = 100 + rand() * 300; index.set(n.id, i); return { n, x: W / 2 + Math.cos(a) * d, y: H / 2 + Math.sin(a) * d, vx: 0, vy: 0, pinned: false }; });
    const links = model.links.map(l => ({ a: index.get(l.a), b: index.get(l.b), len: { collection: 85, tag: 150, ai: 200 }[l.kind], k: { collection: .06, tag: .012, ai: .008 }[l.kind] }));
    sim = { nodes, links, alpha: 1, raf: 0 };
    for (let i = 0; i < (reduceMotion ? 320 : 140); i++) step();
    paint(); fit();
    if (!reduceMotion) { sim.alpha = Math.max(sim.alpha, .3); loop(); }
  }
  function step() {
    const { nodes, links } = sim, count = nodes.length;
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
      const p = nodes[i], q = nodes[j]; let dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
      if (d2 > 640000) continue;
      if (d2 < 1) { dx = Math.random() - .5; dy = Math.random() - .5; d2 = 1; }
      const d = Math.sqrt(d2), f = (5000 + (p.n.r + q.n.r) * 80) / d2 * sim.alpha;
      p.vx += dx / d * f; p.vy += dy / d * f; q.vx -= dx / d * f; q.vy -= dy / d * f;
    }
    for (const l of links) {
      const p = nodes[l.a], q = nodes[l.b], dx = q.x - p.x, dy = q.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - l.len) * l.k * sim.alpha;
      p.vx += dx / d * f; p.vy += dy / d * f; q.vx -= dx / d * f; q.vy -= dy / d * f;
    }
    for (const p of nodes) {
      p.vx += (W / 2 - p.x) * .004 * sim.alpha; p.vy += (H / 2 - p.y) * .004 * sim.alpha;
      if (p.pinned) { p.vx = p.vy = 0; continue; }
      p.vx *= .8; p.vy *= .8; p.x += p.vx; p.y += p.vy;
    }
    sim.alpha *= .985;
  }
  function loop() {
    cancelAnimationFrame(sim.raf);
    const tick = () => { if (disposed || !sim) return; step(); paint(); sim.raf = sim.alpha > .02 ? requestAnimationFrame(tick) : 0; };
    sim.raf = requestAnimationFrame(tick);
  }
  function stopSim() { if (sim) cancelAnimationFrame(sim.raf); sim = null; }
  function paint() {
    const svg = root.querySelector('#graph-svg'); if (!svg || !sim) return;
    sim.nodes.forEach((p, i) => svg.querySelector(`[data-node="${i}"]`)?.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`));
    sim.links.forEach((l, i) => {
      const line = svg.querySelector(`[data-link="${i}"]`), a = sim.nodes[l.a], b = sim.nodes[l.b];
      if (line) { line.setAttribute('x1', a.x.toFixed(1)); line.setAttribute('y1', a.y.toFixed(1)); line.setAttribute('x2', b.x.toFixed(1)); line.setAttribute('y2', b.y.toFixed(1)); }
    });
  }
  function fit() {
    if (!sim || !sim.nodes.length) return;
    const xs = sim.nodes.map(p => p.x), ys = sim.nodes.map(p => p.y), pad = 60;
    const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
    const scale = Math.max((x1 - x0) / W, (y1 - y0) / H);
    viewBox = { x: (x0 + x1) / 2 - W * scale / 2, y: (y0 + y1) / 2 - H * scale / 2, w: W * scale, h: H * scale }; applyView();
  }
  const applyView = () => root.querySelector('#graph-svg')?.setAttribute('viewBox', `${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`);

  /* ---------- markup ---------- */
  function svgMarkup() {
    const lines = model.links.map((l, i) => `<line class="graph-edge edge-${l.kind}" data-link="${i}"><title>${esc(l.label)}</title></line>`).join('');
    const nodes = model.nodes.map((n, i) => {
      const group = n.kind !== 'source';
      return `<g class="graph-node ${n.kind}${group ? ' group' : ''}" data-node="${i}" role="button" tabindex="0" aria-label="${esc((group ? 'Collection' : 'Source') + ': ' + n.label + '. Show details')}" aria-controls="graph-detail">
        <title>${esc(n.label)}</title><circle class="node-shape" r="${n.r.toFixed(1)}"/>
        <text class="label" y="${(n.r + 13).toFixed(1)}" aria-hidden="true">${esc(short(n.label))}</text></g>`;
    }).join('');
    return `<svg id="graph-svg" class="${model.nodes.length <= 20 ? 'labels-all' : ''}" viewBox="0 0 ${W} ${H}" role="group" aria-labelledby="graph-title graph-description"><title id="graph-title">Knowledge graph of your saved sources</title><desc id="graph-description">Large circles are collections and small circles are sources. Lines show saved collections, shared tags or AI-suggested similarity. Drag nodes to rearrange, scroll to zoom, Tab to a node and press Enter to inspect. The Connections list shows the same sources without a diagram.</desc><g>${lines}${nodes}</g></svg>`;
  }
  const neighbors = id => model.links.filter(l => l.a === id || l.b === id)
    .map(l => ({ link: l, other: model.byId.get(l.a === id ? l.b : l.a) })).filter(x => x.other);
  const focusButton = (n, text) => `<button type="button" class="link-button" data-focus="${esc(n.id)}">${esc(text || n.label)}</button>`;

  function discovery() {
    const sources = model.nodes.filter(n => n.kind === 'source'), groups = model.nodes.filter(n => n.kind !== 'source');
    const groupOf = n => groupFor(byRecordId.get(n.recordId))?.id;
    const cross = model.links.filter(l => l.kind !== 'collection' && groupOf(model.byId.get(l.a)) !== groupOf(model.byId.get(l.b)))
      .sort((x, y) => (y.kind === 'ai') - (x.kind === 'ai') || (y.score || 0) - (x.score || 0)).slice(0, 4);
    const lonely = sources.filter(n => n.degree === 0).slice(0, 4);
    const thin = groups.filter(g => model.links.filter(l => l.kind === 'collection' && (l.b === g.id || l.a === g.id)).length === 1).slice(0, 4);
    const aiNote = ai.state === 'loading' ? 'Finding AI-suggested links…' : ai.state === 'error' ? 'AI-suggested links are unavailable right now.' : ai.state === 'off' ? (account?.available ? 'Log in to add AI-suggested links between related sources.' : '') : '';
    return `<p class="eyebrow">DISCOVER</p><h2>Your research, connected</h2><p class="meta">${model.shown} sources · ${groups.length} collections · ${model.links.length} links</p>${aiNote ? `<p class="help">${esc(aiNote)}</p>` : ''}
      <h3>Unexpected connections</h3>${cross.length ? `<ul class="discover">${cross.map(l => `<li>${focusButton(model.byId.get(l.a))} ↔ ${focusButton(model.byId.get(l.b))}<br><span class="help">${esc(l.label)} · different collections</span></li>`).join('')}</ul>` : '<p class="help">No links across collections yet. Add tags, or log in for AI-suggested links.</p>'}
      <h3>Possible gaps</h3>${lonely.length || thin.length ? `<ul class="discover">${thin.map(g => `<li>${focusButton(g)}<br><span class="help">Only one source here. Worth adding more?</span></li>`).join('')}${lonely.map(n => `<li>${focusButton(n)}<br><span class="help">Not linked to anything yet.</span></li>`).join('')}</ul>` : '<p class="help">Every source here is connected to something.</p>'}
      <p class="help">Select any circle to see why it is connected. Links are suggestions for exploring, not claims that sources agree.</p>`;
  }
  function detail() {
    const node = model.byId.get(selectedId);
    if (!node) return discovery();
    const links = neighbors(node.id);
    const linkList = links.length ? `<h3>Connected to</h3><ul class="discover">${links.slice(0, 12).map(({ link, other }) => `<li>${focusButton(other)}<br><span class="help">${esc(link.label)}</span></li>`).join('')}</ul>${links.length > 12 ? `<p class="help">And ${links.length - 12} more.</p>` : ''}` : '<p class="help">No visible links. Add a collection or tags, or turn on more link types.</p>';
    if (node.kind !== 'source') {
      const members = model.nodes.filter(n => n.kind === 'source' && groupFor(byRecordId.get(n.recordId))?.id === node.id);
      return `<p class="eyebrow">${grouping === 'para' ? 'SAVED PARA COLLECTION' : grouping === 'research' ? 'RESEARCH PROJECT' : 'COLLECTION'}</p><h2>${esc(node.label)}</h2><p class="meta">${members.length} source${members.length === 1 ? '' : 's'}</p>
        ${account?.user ? `<div class="actions"><button type="button" class="secondary" data-chat-node="${esc(node.id)}">Ask AI about this collection</button></div>` : ''}<div class="notice"><strong>Connection basis</strong><p>${grouping === 'para' ? 'Each linked source has this exact saved category and collection.' : grouping === 'research' ? 'Each linked source is a resource in an area of this project.' : 'Each linked source has this exact project label.'} Shared membership is not a claim that the articles agree.</p></div><h3>Sources</h3><ul>${members.map(n => `<li><a href="#details/${encodeURIComponent(n.recordId)}">${esc(n.label)}</a></li>`).join('')}</ul>`;
    }
    const r = byRecordId.get(node.recordId), tags = tagsOf(r);
    let host = 'Source'; try { host = new URL(r.url).hostname; } catch { /* keep default */ }
    return `<p class="eyebrow">SAVED SOURCE</p><h2>${esc(r.title)}</h2><p class="source-domain">${esc(host)}</p>${tags.length ? `<p class="tag-row">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</p>` : ''}<h3>Your original note</h3><p class="quote">${esc(r.whySaved)}</p>${r.ai?.summary ? `<h3>AI summary</h3><p>${esc(r.ai.summary)}</p>` : ''}${linkList}
      <div class="actions"><a class="button" href="#details/${encodeURIComponent(r.id)}">View source details</a><a class="button secondary" href="${esc(C.safeURL(r.url))}" target="_blank" rel="noopener noreferrer">Open Original ↗</a>${account?.user ? `<button type="button" class="secondary" data-chat-node="${esc(node.id)}">Ask AI about this</button>` : ''}</div>`;
  }
  const dateLabel = () => (times.length ? new Date(cutoffTime()).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'all dates');

  function draw() {
    stopSim(); model = buildModel();
    if (!model.byId.has(selectedId)) selectedId = null;
    const aiLabel = ai.state === 'loading' ? 'AI-suggested (loading…)' : ai.state === 'ready' ? 'AI-suggested' : 'AI-suggested (log in)';
    const sourcesInView = model.nodes.filter(n => n.kind === 'source');
    root.innerHTML = `<div class="section-bar"><div class="segmented" role="group" aria-label="Graph presentation"><button type="button" data-view="graph" aria-pressed="${view === 'graph'}">Graph View</button><button type="button" data-view="list" aria-pressed="${view === 'list'}">Connections list</button></div><span class="meta">${model.shown} of ${model.total} sources${model.total > MAX_NODES ? ` (first ${MAX_NODES})` : ''}</span></div>
      <div class="toolbar graph-controls"><div class="field"><label for="graph-search">Find in graph</label><input id="graph-search" type="search" maxlength="100" placeholder="Title or tag…" value="${esc(query)}"></div>
      <fieldset class="link-types"><legend>Show links</legend><label class="consent"><input type="checkbox" data-edge="collection" ${show.collection ? 'checked' : ''}>Collections</label><label class="consent"><input type="checkbox" data-edge="tag" ${show.tag ? 'checked' : ''}>Shared tags</label><label class="consent"><input type="checkbox" data-edge="ai" ${show.ai ? 'checked' : ''} ${ai.state === 'off' ? 'disabled' : ''}>${esc(aiLabel)}</label></fieldset>
      <details class="more-options" ${moreOpen || filter || includeArchived || grouping !== 'project' || cutoff < 100 ? 'open' : ''}><summary>More filters</summary><div class="more-grid"><div class="field"><label for="graph-grouping">Group by</label><select id="graph-grouping"><option value="project">Collections</option><option value="research">Research projects</option><option value="para">Older organization (PARA)</option></select></div>
      <div class="field"><label for="graph-project">Collection</label><select id="graph-project"><option value="">All collections</option><option value="u:">None assigned</option>${groupOptions().map(([key, label]) => `<option value="${esc('p:' + key)}">${esc(label)}</option>`).join('')}</select></div>
      ${times.length > 1 ? `<div class="field"><label for="graph-time">Saved up to <output id="graph-time-label">${esc(dateLabel())}</output></label><input id="graph-time" type="range" min="0" max="100" value="${cutoff}"></div>` : ''}
      <label class="consent"><input id="graph-archives" type="checkbox">Include archived</label></div></details></div>` +
      (!sourcesInView.length ? `<div class="empty"><h2>${records.length ? 'No sources in this selection' : 'A graph starts with your sources'}</h2><p>${records.length ? 'Change the filters above.' : 'Load the sample library or import your bookmarks to see connections appear.'}</p><a class="button" href="#import">Load sample library or import</a></div>` :
      `<div class="graph-layout"><div class="graph-main"><div class="graph-canvas" ${view === 'list' ? 'hidden' : ''}>${view === 'graph' ? svgMarkup() : ''}</div><div class="connection-list" ${view === 'graph' ? 'hidden' : ''}>
      ${sourcesInView.map(n => { const r = byRecordId.get(n.recordId), links = neighbors(n.id); return `<div class="connection-row"><button type="button" data-node="${model.nodes.indexOf(n)}" aria-controls="graph-detail">${esc(r.title)}</button><p>${groupFor(r) ? `Collection: ${esc(groupFor(r).label)} · ` : ''}${links.length} link${links.length === 1 ? '' : 's'}</p><a href="#details/${encodeURIComponent(r.id)}">Source Details</a></div>`; }).join('')}</div>
      <div class="graph-tools"><div class="legend"><span class="legend-line collection">Collection</span><span class="legend-line tag">Shared tag</span><span class="legend-line ai">AI-suggested</span></div>${view === 'graph' ? '<div class="actions"><button type="button" class="secondary" data-zoom="in" aria-label="Zoom in">+</button><button type="button" class="secondary" data-zoom="out" aria-label="Zoom out">−</button><button type="button" class="secondary" data-zoom="reset">Reset view</button></div>' : ''}</div></div>
      <aside class="graph-detail" id="graph-detail" tabindex="-1">${detail()}</aside></div>
      <p class="help">${view === 'graph' ? 'Drag circles to rearrange, drag the background to pan, scroll to zoom. Dashed lines are AI suggestions to explore, not verified relationships.' : 'The list shows the same sources and link counts as the graph.'}</p>`);
    root.querySelector('#graph-project').value = filter;
    root.querySelector('#graph-grouping').value = grouping;
    root.querySelector('#graph-archives').checked = includeArchived;
    if (sourcesInView.length && view === 'graph') { colorize(); startSim(); highlight(); }
  }

  // Colors are applied through the DOM API because the CSP forbids inline style attributes.
  function colorize() {
    const svg = root.querySelector('#graph-svg'); if (!svg) return;
    model.nodes.forEach((n, i) => {
      const shape = svg.querySelector(`[data-node="${i}"] .node-shape`); if (!shape) return;
      shape.style.fill = n.color; shape.style.stroke = n.color; shape.style.fillOpacity = n.kind === 'source' ? '.92' : '.18';
    });
  }
  function highlight() {
    const svg = root.querySelector('#graph-svg'); if (!svg || !model) return;
    const q = query.trim().toLowerCase(), near = new Set();
    if (selectedId) { near.add(selectedId); for (const { other } of neighbors(selectedId)) near.add(other.id); }
    const matches = id => {
      const n = model.byId.get(id), r = n.recordId && byRecordId.get(n.recordId);
      return n.label.toLowerCase().includes(q) || (!!r && tagsOf(r).some(t => t.includes(q)));
    };
    model.nodes.forEach((n, i) => {
      const el = svg.querySelector(`[data-node="${i}"]`); if (!el) return;
      el.classList.toggle('selected', n.id === selectedId);
      el.classList.toggle('match', !!q && matches(n.id));
      el.classList.toggle('dim', (!!q && !matches(n.id)) || (!q && !!selectedId && !near.has(n.id)));
    });
    model.links.forEach((l, i) => svg.querySelector(`[data-link="${i}"]`)?.classList.toggle('dim',
      (!!selectedId && l.a !== selectedId && l.b !== selectedId) || (!!q && !(matches(l.a) || matches(l.b)))));
  }
  function select(id) {
    if (!model.byId.has(id)) return;
    selectedId = id; const pane = root.querySelector('#graph-detail'); pane.innerHTML = detail(); highlight(); pane.focus({ preventScroll: true });
  }

  /* ---------- interaction ---------- */
  function toSvg(event) {
    const svg = root.querySelector('#graph-svg'), pt = svg.createSVGPoint(); pt.x = event.clientX; pt.y = event.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }
  function onPointerDown(event) {
    const svg = event.target.closest('#graph-svg'); if (!svg || !sim || event.button > 0) return;
    const nodeEl = event.target.closest('[data-node]'), start = toSvg(event), origin = { ...viewBox };
    const p = nodeEl ? sim.nodes[Number(nodeEl.dataset.node)] : null; let moved = false;
    svg.setPointerCapture?.(event.pointerId);
    const move = e => {
      if (!moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) <= 4) return;
      moved = true;
      const here = toSvg(e);
      if (p) { p.pinned = true; p.x = here.x; p.y = here.y; sim.alpha = Math.max(sim.alpha, .25); if (!sim.raf) loop(); paint(); }
      else { viewBox = { ...origin, x: origin.x - (here.x - start.x), y: origin.y - (here.y - start.y) }; applyView(); }
    };
    const up = () => {
      svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', up);
      if (p) p.pinned = false;
      if (!moved && nodeEl) select(model.nodes[Number(nodeEl.dataset.node)].id);
      else if (!moved) { selectedId = null; root.querySelector('#graph-detail').innerHTML = detail(); highlight(); }
    };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  }
  function zoomBy(factor, center) {
    const cx = center?.x ?? viewBox.x + viewBox.w / 2, cy = center?.y ?? viewBox.y + viewBox.h / 2;
    const w = Math.min(W * 4, Math.max(W / 5, viewBox.w * factor)), scale = w / viewBox.w;
    viewBox = { x: cx - (cx - viewBox.x) * scale, y: cy - (cy - viewBox.y) * scale, w, h: viewBox.h * scale }; applyView();
  }
  const onWheel = event => { if (!event.target.closest('#graph-svg')) return; event.preventDefault(); zoomBy(event.deltaY > 0 ? 1.12 : .89, toSvg(event)); };
  function onClick(event) {
    const target = event.target.closest('[data-node],[data-view],[data-zoom],[data-focus],[data-chat-node]'); if (!target || !root.contains(target)) return;
    if (target.closest('#graph-svg')) return; // pointer handlers own clicks inside the diagram
    if (target.dataset.node !== undefined) { select(model.nodes[Number(target.dataset.node)].id); return; }
    if (target.dataset.focus) { select(target.dataset.focus); return; }
    if (target.dataset.chatNode) {
      const node = model.byId.get(target.dataset.chatNode), isSource = node.kind === 'source';
      window.HiveMindChat?.open({ focusId: isSource ? node.recordId : undefined,
        prompt: isSource ? `What is "${node.label}" about, and how does it connect to my other saved sources?` : `Summarize what my saved sources in "${node.label}" say, and what might be missing.` });
      return;
    }
    if (target.dataset.view) { view = target.dataset.view; draw(); root.querySelector(`[data-view="${view}"]`).focus(); return; }
    if (target.dataset.zoom === 'reset') { if (sim) { sim.alpha = .6; loop(); } fit(); return; }
    zoomBy(target.dataset.zoom === 'in' ? .8 : 1.25);
  }
  const onKey = event => {
    const node = event.target.closest('g[data-node]');
    if (node && ['Enter', ' '].includes(event.key)) { event.preventDefault(); select(model.nodes[Number(node.dataset.node)].id); }
  };
  const onInput = event => {
    if (event.target.id === 'graph-search') { query = event.target.value; highlight(); }
    else if (event.target.id === 'graph-time') { cutoff = Number(event.target.value); root.querySelector('#graph-time-label').textContent = dateLabel(); }
  };
  const onChange = event => {
    const t = event.target, redraw = id => { selectedId = null; draw(); root.querySelector(id)?.focus(); };
    if (t.id === 'graph-grouping') { grouping = t.value; filter = ''; redraw('#graph-grouping'); }
    else if (t.id === 'graph-archives') { includeArchived = t.checked; redraw('#graph-archives'); }
    else if (t.id === 'graph-project') { filter = t.value; redraw('#graph-project'); }
    else if (t.id === 'graph-time') { cutoff = Number(t.value); redraw('#graph-time'); }
    else if (t.dataset.edge) { show[t.dataset.edge] = t.checked; draw(); root.querySelector(`[data-edge="${t.dataset.edge}"]`).focus(); }
  };
  // The toggle event does not bubble, so listen in the capture phase to keep the panel open across redraws.
  root.addEventListener('toggle', event => { if (event.target.classList?.contains('more-options')) moreOpen = event.target.open; }, true);
  root.addEventListener('click', onClick); root.addEventListener('keydown', onKey); root.addEventListener('change', onChange);
  root.addEventListener('input', onInput); root.addEventListener('pointerdown', onPointerDown); root.addEventListener('wheel', onWheel, { passive: false });
  draw();

  if (ai.state === 'loading') {
    account.request('/api/ai/links').then(result => {
      if (disposed) return;
      if (result.ok) { ai.edges = result.data.edges || []; ai.state = 'ready'; } else ai.state = 'error';
    }).catch(() => { ai.state = 'error'; }).finally(() => { if (!disposed) draw(); });
  }
  return () => {
    disposed = true; stopSim();
    root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey); root.removeEventListener('change', onChange);
    root.removeEventListener('input', onInput); root.removeEventListener('pointerdown', onPointerDown); root.removeEventListener('wheel', onWheel);
  };
};
