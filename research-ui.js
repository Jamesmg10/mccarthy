/* My Research screens: Overview, Projects, a project's areas, and an area's resources. */
window.mountResearch = function ({ root, snapshot, view = '' }) {
  const C = window.HiveMindCore, R = window.HiveMindResearch, esc = C.escapeHTML;
  const records = snapshot.records, byId = new Map(records.map(r => [r.id, r]));
  const [kind, idA, idB] = view.split('/');
  let doc, showProjectForm = false, disposed = false, ticket = 0;
  const gather = { open: false, loading: false, items: [], showAll: false };
  try { doc = R.read(localStorage).doc; }
  catch (error) { root.innerHTML = `<div class="page-head"><div><h1>My Research</h1></div></div><p class="notice error" role="alert">${esc(error.message)}</p>`; return () => {}; }

  const save = next => { R.write(localStorage, next); doc = next; draw(); };
  const fail = message => { const box = root.querySelector('[data-error]'); if (box) box.innerHTML = `<p class="notice error" role="alert">${esc(message)}</p>`; };
  const link = (hash, label) => `<a href="${hash}">${esc(label)}</a>`;
  const projectHref = id => `#mind/project/${encodeURIComponent(id)}`;
  const areaHref = (p, a) => `#mind/area/${encodeURIComponent(p)}/${encodeURIComponent(a)}`;
  const head = (title, text) => `<div class="page-head"><div><h1>${esc(title)}</h1>${text ? `<p>${esc(text)}</p>` : ''}</div></div>`;
  const domain = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const stats = c => `${plural(c.projects, 'project')} · ${plural(c.areas, 'area')} · ${plural(c.resources, 'resource')}${c.archived ? ` · ${c.archived} archived` : ''}`;
  const sub = rec => `${esc(domain(rec.url))}${rec.project ? ` · ${esc(rec.project)}` : ''}`;

  const steps = () => `<ol class="how-steps"><li><strong>1. Create a project</strong><span>Name something you are working toward, like a paper or a decision.</span></li>
    <li><strong>2. Add areas</strong><span>Themes or questions it needs to cover, like “Policy” or “Evidence”.</span></li>
    <li><strong>3. Gather resources</strong><span>Each area suggests matching bookmarks. Add the ones you want.</span></li>
    <li><strong>4. Archive</strong><span>Done with a source? Archive it. You can restore it any time.</span></li></ol>`;
  const projectCard = p => {
    const c = R.counts({ projects: [p] });
    return `<article class="card"><h2>${link(projectHref(p.id), p.name)}</h2>${p.goal ? `<p>${esc(p.goal)}</p>` : ''}<p class="meta">${esc(plural(c.areas, 'area'))} · ${esc(plural(c.resources, 'resource'))}${c.archived ? ` · ${c.archived} archived` : ''}</p>
      <div class="actions"><a class="button secondary" href="${projectHref(p.id)}">Open</a></div></article>`;
  };

  function overview() {
    const c = R.counts(doc);
    root.innerHTML = head('My Research', 'Turn your bookmarks into focused research.') + steps() +
      `<div class="actions"><a class="button" href="#mind/projects">${doc.projects.length ? 'Open my projects' : 'Create your first project'}</a>${records.length ? '' : '<a class="button secondary" href="#import">Load sample bookmarks first</a>'}</div>` +
      (doc.projects.length ? `<p class="help">${esc(stats(c))}</p><h2>Recent projects</h2><div class="source-list">${doc.projects.slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 4).map(projectCard).join('')}</div>` : '');
  }

  function projects() {
    const none = !doc.projects.length, open = none || showProjectForm;
    root.innerHTML = head('Projects', 'A project is something you are working toward, like a paper, a talk or a decision.') +
      `<details class="how-to" ${none ? 'open' : ''}><summary>How projects work</summary>${steps()}</details>` +
      (open ? `<form class="card editor" id="project-form" novalidate><h2>${none ? 'Start your first project' : 'New project'}</h2>
        <div class="field"><label for="project-name">What are you working toward?</label><input id="project-name" maxlength="100" required placeholder="Thesis on urban heat" autocomplete="off"></div>
        <div class="field"><label for="project-goal">Goal <span class="muted">(optional)</span></label><input id="project-goal" maxlength="500" placeholder="Understand how cities can cool neighborhoods" autocomplete="off"><p class="help">A sentence helps suggestions find the right bookmarks.</p></div>
        <div data-error role="alert"></div><div class="actions"><button type="submit">Create project</button>${none ? '' : '<button type="button" class="secondary" data-act="hide-project-form">Cancel</button>'}</div></form>`
        : '<div class="actions"><button type="button" data-act="show-project-form">+ Create a project</button></div>') +
      (none ? '' : `<div class="source-list">${doc.projects.map(projectCard).join('')}</div>`);
    if (open) root.querySelector('#project-name').focus();
  }

  function project() {
    const p = doc.projects.find(x => x.id === idA);
    if (!p) return missing('That project was not found.');
    root.innerHTML = `<p class="breadcrumb">${link('#mind/projects', '← Projects')}</p>` + head(p.name, p.goal) +
      `<p class="notice"><strong>${p.areas.length ? 'Add another area, or open one to gather resources.' : 'Next: add an area.'}</strong> An area is a theme or question this project needs to cover, like “Policy options” or “Evidence”.</p>
      <form class="inline-form" id="area-form" novalidate><label class="sr" for="area-name">Area name</label><input id="area-name" maxlength="100" placeholder="Name an area, for example Policy options" autocomplete="off" required><button type="submit">+ Add area</button></form>
      <div data-error role="alert"></div>` +
      (p.areas.length ? `<div class="source-list">${p.areas.map(a => { const c = R.counts({ projects: [{ areas: [a] }] });
        return `<article class="card"><h2>${link(areaHref(p.id, a.id), a.name)}</h2><p class="meta">${esc(plural(c.resources, 'resource'))}${c.archived ? ` · ${c.archived} archived` : ''}</p><div class="actions"><a class="button secondary" href="${areaHref(p.id, a.id)}">Open</a></div></article>`; }).join('')}</div>` : '') +
      '<div class="actions danger-zone"><button type="button" class="secondary" data-act="delete-project">Delete project</button></div>';
    root.querySelector('#area-name').focus();
  }

  const resourceRow = (r, name) => { const rec = byId.get(r.recordId);
    return `<label class="resource-row"><input type="checkbox" name="${name}" value="${esc(r.recordId)}"><span>${rec ? `<a href="#details/${encodeURIComponent(rec.id)}">${esc(rec.title)}</a><small>${sub(rec)}</small>` : '<em>This bookmark is no longer in your library.</em>'}</span></label>`; };

  function gatherPanel(a) {
    if (!gather.open) return '<div class="actions"><button type="button" data-act="open-gather">+ Add resources</button></div>';
    const taken = new Set(a.resources.map(r => r.recordId)), suggested = new Set(gather.items.map(i => i.record.id));
    const rest = records.filter(r => !taken.has(r.id) && !suggested.has(r.id)).sort((x, y) => x.title.localeCompare(y.title));
    const row = (rec, reason) => `<label class="resource-row"><input type="checkbox" name="gather" value="${esc(rec.id)}"><span><a href="#details/${encodeURIComponent(rec.id)}">${esc(rec.title)}</a><small>${sub(rec)}${reason ? ` · ${esc(reason)}` : ''}</small></span></label>`;
    const showRest = gather.showAll || (!gather.loading && !gather.items.length);
    return `<section class="card"><h2>Gather resources</h2><p class="help">Suggested from the words in this area, its project and your goal${window.HiveMindAccount?.user ? ', and from the meaning of your notes' : ''}. Tick the ones that belong.</p>
      ${gather.loading ? '<p class="help" role="status">Looking through your bookmarks…</p>' : gather.items.length ? `<div class="resource-list">${gather.items.map(i => row(i.record, i.reason)).join('')}</div>` : '<p class="help">No close matches yet. Pick from all your bookmarks below.</p>'}
      ${showRest ? `<div class="resource-list">${rest.map(r => row(r, '')).join('') || '<p class="help">All your bookmarks are already in this area.</p>'}</div>` : (rest.length ? '<div class="actions"><button type="button" class="secondary" data-act="show-all">Show all other bookmarks</button></div>' : '')}
      <div class="actions"><button type="button" data-act="add-gathered">Add selected</button><button type="button" class="secondary" data-act="close-gather">Close</button></div></section>`;
  }

  function area() {
    const p = doc.projects.find(x => x.id === idA), a = p?.areas.find(x => x.id === idB);
    if (!a) return missing('That area was not found.');
    const active = a.resources.filter(r => !r.archived), archived = a.resources.filter(r => r.archived);
    root.innerHTML = `<p class="breadcrumb">${link(projectHref(p.id), `← ${p.name}`)}</p>` + head(a.name, `An area in ${p.name}. Resources are the bookmarks that support it.`) +
      gatherPanel(a) + '<div data-error role="alert"></div>' +
      `<section><h2>Resources <span class="muted">(${active.length})</span></h2>` +
      (active.length ? `<div class="resource-list">${active.map(r => resourceRow(r, 'pick')).join('')}</div><div class="actions"><button type="button" class="secondary" data-act="archive">Archive selected</button><button type="button" class="secondary" data-act="remove">Remove selected</button></div>`
        : '<p class="help">No resources yet. Use “Add resources” to gather bookmarks for this area.</p>') + '</section>' +
      (archived.length ? `<details class="card"><summary>Archived (${archived.length})</summary><div class="resource-list">${archived.map(r => resourceRow(r, 'restore')).join('')}</div><div class="actions"><button type="button" class="secondary" data-act="restore">Restore selected</button></div></details>` : '') +
      '<div class="actions danger-zone"><button type="button" class="secondary" data-act="delete-area">Delete area</button></div>';
  }

  async function loadGather(p, a) {
    const mine = ++ticket;
    gather.open = true; gather.loading = true; gather.items = []; gather.showAll = false; draw();
    const items = new Map();
    if (window.HiveMindAccount?.user) {
      try {
        const result = await window.HiveMindAccount.request('/api/ai/search', { method: 'POST', body: { query: `${a.name} ${p.name} ${p.goal || ''}`.trim() } });
        if (result.ok) for (const m of result.data.matches || []) { const rec = byId.get(m.id); if (rec && !a.resources.some(r => r.recordId === rec.id)) items.set(rec.id, { record: rec, reason: 'similar in meaning' }); }
      } catch { /* word matches still work */ }
    }
    for (const s of R.suggest(records, p, a)) if (!items.has(s.record.id)) items.set(s.record.id, { record: s.record, reason: 'matches your words' });
    if (disposed || mine !== ticket) return;
    gather.items = [...items.values()].slice(0, 10); gather.loading = false; draw();
  }

  function missing(message) { root.innerHTML = head('Not found', message) + '<a class="button secondary" href="#mind/projects">Back to Projects</a>'; }
  function draw() {
    if (kind === 'projects') projects();
    else if (kind === 'project') project();
    else if (kind === 'area') area();
    else overview();
  }
  const picked = name => [...root.querySelectorAll(`input[name="${name}"]:checked`)].map(el => el.value);
  const here = () => doc.projects.find(x => x.id === idA)?.areas.find(x => x.id === idB);

  function onSubmit(event) {
    event.preventDefault();
    try {
      if (event.target.id === 'project-form') {
        const { doc: next, id } = R.addProject(doc, { name: root.querySelector('#project-name').value, goal: root.querySelector('#project-goal').value });
        R.write(localStorage, next); location.hash = projectHref(id);
      } else if (event.target.id === 'area-form') {
        const { doc: next, id } = R.addArea(doc, idA, root.querySelector('#area-name').value);
        R.write(localStorage, next); location.hash = areaHref(idA, id);
      }
    } catch (error) { fail(error.message); }
  }
  function onClick(event) {
    const act = event.target.closest('[data-act]')?.dataset.act; if (!act) return;
    const needPick = (ids, text) => { if (!ids.length) { fail(text); return false; } return true; };
    try {
      if (act === 'show-project-form') { showProjectForm = true; draw(); }
      else if (act === 'hide-project-form') { showProjectForm = false; draw(); }
      else if (act === 'delete-project') { if (confirm('Delete this project and its areas? Your bookmarks are not deleted.')) { R.write(localStorage, R.deleteProject(doc, idA)); location.hash = '#mind/projects'; } }
      else if (act === 'delete-area') { if (confirm('Delete this area? Your bookmarks are not deleted.')) { R.write(localStorage, R.deleteArea(doc, idA, idB)); location.hash = projectHref(idA); } }
      else if (act === 'open-gather') loadGather(doc.projects.find(x => x.id === idA), here());
      else if (act === 'close-gather') { gather.open = false; ticket++; draw(); }
      else if (act === 'show-all') { const keep = picked('gather'); gather.showAll = true; draw(); keep.forEach(v => { const el = root.querySelector(`input[name="gather"][value="${CSS.escape(v)}"]`); if (el) el.checked = true; }); }
      else if (act === 'add-gathered') { const ids = picked('gather'); if (needPick(ids, 'Tick at least one bookmark first.')) { gather.open = false; ticket++; save(R.addResources(doc, idA, idB, ids).doc); } }
      else if (act === 'archive') { const ids = picked('pick'); if (needPick(ids, 'Tick the resources to archive first.')) save(R.setArchived(doc, idA, idB, ids, true)); }
      else if (act === 'restore') { const ids = picked('restore'); if (needPick(ids, 'Tick the resources to restore first.')) save(R.setArchived(doc, idA, idB, ids, false)); }
      else if (act === 'remove') { const ids = picked('pick'); if (needPick(ids, 'Tick the resources to remove first.')) save(R.removeResources(doc, idA, idB, ids)); }
    } catch (error) { fail(error.message); }
  }
  root.addEventListener('submit', onSubmit); root.addEventListener('click', onClick);
  draw();
  // A new, empty area starts by suggesting bookmarks, so there is nothing to find or type.
  if (kind === 'area') { const a = here(), p = doc.projects.find(x => x.id === idA); if (a && !a.resources.length) loadGather(p, a); }
  return () => { disposed = true; ticket++; root.removeEventListener('submit', onSubmit); root.removeEventListener('click', onClick); };
};
