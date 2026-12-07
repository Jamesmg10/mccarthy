/* Local research workspace. Existing storage key and API contract preserved. */
(() => {
  'use strict';
  const C = window.HiveMindCore, esc = C.escapeHTML, app = document.getElementById('app');
  let cleanup = null, savedNotice = '';
  // Home is a search-first landing page. The left rail holds three sections that each branch into pages.
  const SECTIONS = {
    library: [['All bookmarks','#library','library'],['Add a bookmark','#save','save'],['Import','#import','import']],
    research: [['Overview','#mind','mind/'],['Projects','#mind/projects','mind/projects']],
    thoughts: [['Knowledge graph','#graph','graph']]
  };
  const sectionOf = page => page === 'graph' ? 'thoughts' : page === 'mind' ? 'research' : ['library','save','edit','details','import'].includes(page) ? 'library' : null;
  function drawNav(page,value) {
    const section = sectionOf(page);
    document.body.classList.toggle('home',page === 'home');
    document.body.classList.toggle('welcome',page === 'welcome');
    const key = page === 'mind' ? (/^(project|area)\//.test(value) ? 'mind/projects' : `mind/${value}`) : ['details','edit'].includes(page) ? 'library' : page;
    for (const [name,links] of Object.entries(SECTIONS)) {
      const main = document.querySelector(`[data-section="${name}"]`), sub = document.querySelector(`[data-sub="${name}"]`), active = name === section;
      if (active) main.setAttribute('aria-current','page'); else main.removeAttribute('aria-current');
      sub.hidden = !active;
      sub.innerHTML = active ? links.map(([label,link,id]) => `<a href="${link}"${id && id === key ? ' aria-current="page"' : ''}>${label}</a>`).join('') : '';
    }
  }
  // First-visit choice: log in, create an account, or carry on as a guest.
  function welcome() {
    app.innerHTML = `<section class="welcome"><svg class="home-brain" aria-hidden="true" viewBox="0 0 48 48"><use href="#brain-half"/><use href="#brain-half" transform="matrix(-1 0 0 1 48 0)"/><path d="M24 9V39"/></svg>
      <h1>Welcome to HiveMind</h1>
      <p class="welcome-lead">Save the links you care about. Find them again by what you remember, not by the title.</p>
      <div class="welcome-options">
        <article class="card"><h2>Log in</h2><p>Welcome back. Your bookmarks and research are waiting.</p><a class="button secondary" href="#account/login">Log in</a></article>
        <article class="card featured"><h2>Create an account</h2><p>Keep your bookmarks on every device and unlock AI search and chat.</p><a class="button" href="#account/signup">Create account</a></article>
        <article class="card"><h2>Continue as guest</h2><p>Try it right now. Your bookmarks stay on this device only.</p><button type="button" class="secondary" data-account="guest">Continue as guest</button></article>
      </div>
      <h2 class="welcome-how">How HiveMind works</h2>
      <ol class="welcome-steps">
        <li><span class="step-icon"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 6h20a2 2 0 0 1 2 2v34l-12-9-12 9V8a2 2 0 0 1 2-2z"/></svg></span><strong>1. Save</strong><span>Paste a link and, if you like, a note on why it matters.</span></li>
        <li><span class="step-icon"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="21" cy="21" r="12"/><path d="M30 30l11 11"/></svg></span><strong>2. Retrieve</strong><span>Find it by what you remember: search by meaning, ask the AI, or browse.</span></li>
        <li><span class="step-icon"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 14a2 2 0 0 1 2-2h10l4 5h18a2 2 0 0 1 2 2v19a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/></svg></span><strong>3. Organize</strong><span>Turn bookmarks into research with projects, areas and resources.</span></li>
        <li><span class="step-icon"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 32l12-20 16 6M22 12l12 26M10 32l24 6"/><circle cx="10" cy="32" r="4"/><circle cx="22" cy="12" r="4"/><circle cx="38" cy="18" r="4"/><circle cx="34" cy="38" r="4"/></svg></span><strong>4. Explore</strong><span>See how your ideas connect in the knowledge graph.</span></li>
      </ol></section>`;
  }
  function home(records) {
    const projects = [...new Set(records.map(r => (r.project || '').trim()).filter(Boolean))].slice(0,4);
    app.innerHTML = `<section class="home-hero"><svg class="home-brain" aria-hidden="true" viewBox="0 0 48 48"><use href="#brain-half"/><use href="#brain-half" transform="matrix(-1 0 0 1 48 0)"/><path d="M24 9V39"/></svg>
      <h1>What are we looking for?</h1>
      <form class="home-search" id="home-search" role="search" novalidate><label class="sr" for="home-query">Search my bookmarks</label><input id="home-query" name="query" maxlength="500" autocomplete="off" placeholder="Search my bookmarks…" required><button type="submit" aria-label="Search">Search</button></form>
      <p class="home-hint">Describe what you remember, not the title. Try “the article about how sleep helps memory”. Have a link to keep? Paste it here to save it.</p>
      <div id="home-error" role="alert"></div>
      ${projects.length ? `<div class="suggestions" aria-label="Suggested searches">${projects.map(p => `<button type="button" class="secondary" data-suggest="${esc(p)}">${esc(p)}</button>`).join('')}</div>` :
        records.length ? '' : '<div class="actions"><a class="button" href="#import">Load sample bookmarks</a><a class="button secondary" href="#save">Add a bookmark</a></div>'}
      ${records.length ? `<p class="home-count">${records.length} bookmark${records.length === 1 ? '' : 's'} · <a href="#save">Add</a> · <a href="#import">Import</a></p>` : ''}</section>`;
    const form = app.querySelector('#home-search'), input = app.querySelector('#home-query');
    const go = value => {
      const issue = C.queryIssue(value);
      if (issue) { app.querySelector('#home-error').innerHTML = `<p class="notice error">${esc(issue)}</p>`; input.focus(); return; }
      location.hash = searchOrSave(value);
    };
    form.addEventListener('submit',event => { event.preventDefault(); go(input.value); });
    app.querySelector('.suggestions')?.addEventListener('click',event => { const value = event.target.closest('[data-suggest]')?.dataset.suggest; if (value) go(value); });
    input.focus();
  }
  const href = id => `#details/${encodeURIComponent(id)}`;
  const date = value => { const d = new Date(value); return Number.isNaN(d.getTime()) ? 'Date unavailable' : d.toLocaleDateString(); };
  const domain = url => { try { return new URL(url).hostname; } catch { return 'Source'; } };
  const openLink = (r,cls='secondary') => `<a class="button ${cls}" href="${esc(C.safeURL(r.url))}" target="_blank" rel="noopener noreferrer">Open Original ↗</a>`;
  function card(r,evidence='') {
    return `<article class="card"><div class="eyebrow">${esc(r.project || 'Unassigned project')}</div><h2><a href="${href(r.id)}">${esc(r.title)}</a></h2>
      <p class="source-domain">${esc(domain(r.url))} · Saved ${esc(date(r.createdAt))}</p>${window.HiveMindSecondMind.label(r) === 'Inbox' ? '' : `<p class="memory-badge">${esc(window.HiveMindSecondMind.label(r))}</p>`}<p class="original-note">${esc(r.whySaved)}</p>
      ${evidence ? `<div class="evidence"><strong>Why this matches</strong><p>${esc(evidence)}</p></div>` : ''}
      <div class="actions"><a class="button secondary" href="${href(r.id)}">View details</a>${openLink(r)}</div></article>`;
  }
  function head(title,description,action=true) {
    return `<div class="page-head"><div><h1>${title}</h1><p>${description}</p></div></div>`;
  }
  function library(records) {
    app.innerHTML = (savedNotice ? `<p class="notice" role="status">${esc(savedNotice)}</p>` : '') + head('My Bookmarks','Keep the source. Remember why it mattered.') +
      `<div class="toolbar"><p class="stats">${records.length} saved source${records.length === 1 ? '' : 's'} · ${window.HiveMindAccount?.user ? 'Saved to your account' : 'On this device'}</p><div class="field"><label for="library-project">Collection</label><select id="library-project"><option value="">All collections</option>${[...new Set(records.map(r => r.project || '').filter(Boolean))].sort().map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div></div><div id="library-results"></div>`;
    const output = app.querySelector('#library-results'), filter = app.querySelector('#library-project');
    function draw() {
      const rows = records.filter(r => !filter.value || r.project === filter.value).slice().reverse();
      output.className = rows.length ? 'source-list' : '';
      output.innerHTML = rows.length ? rows.map(r => card(r)).join('') : `<div class="empty"><h2>${records.length ? 'No sources in this project' : 'Your library starts here'}</h2><p>Start with a ready-made set of sources, import your bookmarks, or save one link. Collections connect your sources in the graph.</p><div class="actions"><a class="button" href="#import">Load sample library or import</a><a class="button secondary" href="#save">Save a link</a></div></div>`;
    }
    filter.addEventListener('change',draw); draw();
  }
  // A pasted web address means "save this", so one box both finds and adds bookmarks.
  const pastedLink = value => /^(https?:\/\/|www\.)\S+$/i.test(value.trim()) ? C.safeURL(/^www\./i.test(value.trim()) ? `https://${value.trim()}` : value.trim()) : null;
  const searchOrSave = value => { const link = pastedLink(value); return link ? `#save/${encodeURIComponent(link)}` : `#search/${encodeURIComponent(value.trim())}`; };
  function editor(snapshot,id,prefill = '') {
    const original = id ? snapshot.records.find(r => r.id === id) : null;
    if (id && !original) { missing(); return; }
    const r = original || {url:C.safeURL(prefill) || '',title:'',whySaved:'',project:''};
    app.innerHTML = `<p class="breadcrumb"><a href="${original ? href(id) : '#library'}">← ${original ? 'Source Details' : 'My Bookmarks'}</a></p>` +
      head(original ? 'Edit bookmark' : 'Add a bookmark','Paste a link. Everything else is optional.',false) +
      `<form id="saveForm" class="card editor" novalidate><div class="field"><label for="url">Source URL</label><input type="url" id="url" name="url" required value="${esc(r.url)}" placeholder="https://…"></div>
      <div class="suggest-row" id="suggest-row">${window.HiveMindAccount?.user ? '<button type="button" class="secondary" id="suggest">✨ Fill in the rest for me</button><span class="help" id="suggest-status" role="status"></span>' : '<p class="help">' + (window.HiveMindAccount?.available ? '<a href="#account">Log in</a> to have AI read the link and fill in the title, note and collection.' : 'Only the link is required.') + '</p>'}</div>
      <div class="field"><label for="title">Display title <span class="muted">(optional)</span></label><input id="title" name="title" maxlength="240" value="${esc(r.title)}" aria-describedby="title-help"><p class="help" id="title-help">Use your own title. Leaving this blank uses the website domain; HiveMind does not fetch the article title.</p></div>
      <div class="field"><label for="note">Why did you save this? <span class="muted">(optional)</span></label><textarea id="note" name="note" maxlength="2000" aria-describedby="note-help">${esc(r.whySaved)}</textarea><p class="help" id="note-help">Up to 2,000 characters. Leave it blank and we will note where and when you saved it. Your note is preserved exactly as entered.</p></div>
      <div class="field"><label for="project">Collection <span class="muted">(optional)</span></label><input id="project" name="project" maxlength="200" value="${esc(r.project || '')}" placeholder="Research Methods"><p class="help">Up to 200 characters. Sources in the same collection are connected in the graph.</p></div>
      <div id="formError" role="alert"></div><div class="actions"><button type="submit">${original ? 'Save changes' : 'Save bookmark'}</button><a class="button secondary" href="${original ? href(id) : '#library'}">Cancel</a></div></form>`;
    const form = app.querySelector('#saveForm');
    let enriched = null;
    app.querySelector('#suggest')?.addEventListener('click',async event => {
      const button = event.currentTarget, status = app.querySelector('#suggest-status'), link = C.safeURL(form.elements.namedItem('url').value.trim());
      if (!link) { status.textContent = 'Paste a valid link first.'; return; }
      button.disabled = true; status.textContent = 'Reading the page…';
      try {
        const result = await window.HiveMindAccount.request('/api/ai/enrich',{method:'POST',body:{url:link}});
        if (!result.ok) throw new Error(result.data?.error || 'AI suggestions are unavailable.');
        const d = result.data, set = (name,value) => { const el = form.elements.namedItem(name); if (value && !el.value.trim()) el.value = value; };
        set('title',d.title); set('note',d.whySaved); set('project',d.collection);
        enriched = d.fetched ? d : null;
        status.textContent = d.fetched ? 'Suggested by AI from the page text. Edit anything before saving.' : d.reason;
      } catch (error) { status.textContent = error.message; }
      button.disabled = false;
    });
    // A link arrived from the search box: read it for the user when signed in, otherwise go straight to the optional note.
    if (prefill && !original) { const suggest = app.querySelector('#suggest'); if (suggest) suggest.click(); else form.elements.namedItem('note').focus(); }
    form.addEventListener('submit',event => {
      event.preventDefault();
      const value = name => form.elements.namedItem(name).value;
      const url = C.safeURL(value('url').trim());
      const note = value('note').trim() ? value('note') : `Saved from ${domain(url || value('url'))} on ${new Date().toLocaleDateString()}.`;
      const candidate = {whySaved:note,project:value('project')};
      let error = !url ? 'Enter a valid HTTP or HTTPS URL.' : C.recordIssue(candidate);
      if (!error && value('title').length > 240) error = 'The display title exceeds 240 characters.';
      if (error) { app.querySelector('#formError').innerHTML = `<p class="notice error">${esc(error)}</p>`; return; }
      const record = {...(original || {}),id:original?.id || crypto.randomUUID(),url:original && value('url') === original.url ? original.url : url,
        title:value('title').trim() || domain(url),whySaved:candidate.whySaved,project:candidate.project,
        createdAt:original?.createdAt || new Date().toISOString(),updatedAt:new Date().toISOString()};
      if (enriched) { record.tags = enriched.tags; record.ai = {summary:enriched.summary,tags:enriched.tags,model:enriched.model || '',generatedAt:new Date().toISOString()}; }
      try {
        const next = original ? snapshot.records.map(old => old.id === id ? record : old) : [...snapshot.records,record];
        C.writeLibrary(localStorage,next,snapshot.raw);
        savedNotice = original ? 'Changes saved. Your original source and note are available below.' : 'Source saved in this browser.';
        location.hash = href(record.id);
      } catch (e) { app.querySelector('#formError').innerHTML = `<p class="notice error">${esc(e.message || 'Unable to save. Storage may be disabled or full.')}</p>`; }
    });
  }
  function details(records,id,snapshot) {
    const r = records.find(item => item.id === id); if (!r) { missing(); return; }
    app.innerHTML = (savedNotice ? `<p class="notice" role="status">${esc(savedNotice)}</p>` : '') + '<p class="breadcrumb"><a href="#library">← My Bookmarks</a></p>' + head('Source Details','Your source and the context you saved with it.',false) +
      `<article class="card"><div class="eyebrow">SAVED SOURCE</div><h2>${esc(r.title)}</h2><p class="source-domain">${esc(domain(r.url))}</p><div class="detail-grid"><section><h3>Your original note</h3><p class="quote">${esc(r.whySaved)}</p>
      ${r.ai?.summary ? `<div class="notice"><strong>AI summary of the page text</strong><p>${esc(r.ai.summary)}</p><p class="help">Generated by AI when you saved this link. It may miss or misstate details; open the original to check.</p></div>` : '<div class="notice"><strong>No AI summary</strong><p>No summary has been generated for this source. Any excerpt or takeaway below is supplied by you and has not been verified by HiveMind.</p></div>'}
      ${[...new Set([...(r.tags || []),...(r.ai?.tags || [])])].length ? `<p class="tag-row">${[...new Set([...(r.tags || []),...(r.ai?.tags || [])])].map(t => `<span class="tag">${esc(t)}</span>`).join('')}</p>` : ''}</section>
      <aside class="detail-meta"><p><strong>Project</strong><br>${esc(r.project || 'Unassigned')}</p><p><strong>Saved</strong><br>${esc(date(r.createdAt))}</p><p><a href="${esc(C.safeURL(r.url))}" target="_blank" rel="noopener noreferrer">${esc(r.url)}</a></p></aside></div>
      ${C.recordIssue(r) ? `<p class="notice error">Not eligible for meaning-based search: ${esc(C.recordIssue(r))} Edit this source to correct it.</p>` : ''}
      <div class="actions">${openLink(r,'')}<a class="button secondary" href="#edit/${encodeURIComponent(r.id)}">Edit Source</a><a class="button secondary" href="#graph">Explore graph</a>${window.HiveMindAccount?.user ? '<button type="button" class="secondary" id="chat-about">Ask AI about this</button>' : ''}</div></article><div id="related-bookmarks"></div><div id="research-placement"></div><details class="advanced-notes"><summary>Advanced notes (optional)</summary><div id="second-mind-editor"></div></details>`;
    mountRelated(app.querySelector('#related-bookmarks'),r);
    mountPlacement(app.querySelector('#research-placement'),r);
    app.querySelector('#chat-about')?.addEventListener('click',() => window.HiveMindChat.open({focusId:r.id,prompt:`What is "${r.title}" about, and how does it connect to my other saved sources?`}));
    cleanup = window.mountSecondMindEditor({root:app.querySelector('#second-mind-editor'),snapshot,record:r,onSaved:()=>{savedNotice='Second Mind notes saved in this browser.';render();}});
  }
  // Every time a bookmark is added (and when one is opened), AI finds the closest bookmarks and says why they relate.
  async function mountRelated(host,record) {
    const A = window.HiveMindAccount;
    if (!A?.user) { host.innerHTML = A?.available ? '<section class="card"><h2>Related bookmarks</h2><p class="help"><a href="#account/signup">Create an account</a> and HiveMind will connect each new bookmark to related ones using AI.</p></section>' : ''; return; }
    host.innerHTML = '<section class="card"><h2>Related bookmarks</h2><p class="help" role="status">Finding related bookmarks…</p></section>';
    let html;
    try {
      await A.flushNow();
      const result = await A.request('/api/ai/connect',{method:'POST',body:{id:record.id}});
      if (!result.ok) throw new Error(result.data?.error || 'Related bookmarks are unavailable right now.');
      const list = result.data.connections;
      html = list.length ? `<ul class="discover">${list.map(c => `<li><a href="#details/${encodeURIComponent(c.id)}">${esc(c.title)}</a> <span class="tag">similarity ${esc(c.score)}</span>${c.reason ? `<br><span class="help">${esc(c.reason)} <em>(AI-generated)</em></span>` : ''}</li>`).join('')}</ul><p class="help">Suggested by AI from your notes. These are ideas to explore, not proof the sources agree. They also appear as dashed links in the <a href="#graph">knowledge graph</a>.</p>`
        : '<p class="help">No close matches yet. As you add more bookmarks, related ones show up here and in the knowledge graph.</p>';
    } catch (error) { html = `<p class="help">${esc(error.message)}</p>`; }
    if (host.isConnected) host.innerHTML = `<section class="card"><h2>Related bookmarks</h2>${html}</section>`;
  }
  function mountPlacement(host,record) {
    const R = window.HiveMindResearch;
    let doc; try { doc = R.read(localStorage).doc; } catch { return; }
    const placed = R.placements(doc,record.id), areas = doc.projects.flatMap(p => p.areas.map(a => ({p,a})));
    host.innerHTML = `<section class="card"><h2>In my research</h2>${placed.length ? `<ul class="discover">${placed.map(x => `<li><a href="#mind/area/${encodeURIComponent(x.project.id)}/${encodeURIComponent(x.area.id)}">${esc(x.project.name)} › ${esc(x.area.name)}</a>${x.archived ? ' <span class="tag">archived</span>' : ''}</li>`).join('')}</ul>` : '<p class="help">Not part of a project yet.</p>'}
      ${areas.length ? `<form class="inline-form" id="place-form"><label class="sr" for="place-area">Research area</label><select id="place-area">${doc.projects.filter(p => p.areas.length).map(p => `<optgroup label="${esc(p.name)}">${p.areas.map(a => `<option value="${esc(p.id)}/${esc(a.id)}">${esc(a.name)}</option>`).join('')}</optgroup>`).join('')}</select><button type="submit" class="secondary">Add to area</button></form>`
        : '<p class="help"><a href="#mind/projects">Create a project and an area</a> to organize this bookmark.</p>'}</section>`;
    host.querySelector('#place-form')?.addEventListener('submit',event => {
      event.preventDefault();
      const [pid,aid] = host.querySelector('#place-area').value.split('/');
      try { R.write(localStorage,R.addResources(doc,pid,aid,[record.id]).doc); savedNotice = 'Added to your research area.'; render(); }
      catch (error) { host.insertAdjacentHTML('beforeend',`<p class="notice error" role="alert">${esc(error.message)}</p>`); }
    });
  }
  function missing() { app.innerHTML = head('Source not found','This source is not in the library saved in this browser.',false) + '<a class="button secondary" href="#library">Back to Library</a>'; }
  function render() {
    cleanup?.(); cleanup = null;
    let hash;
    try { hash = decodeURIComponent(location.hash.slice(1) || 'home'); } catch { missing(); return; }
    if (hash === 'app') { app.focus(); return; }
    const [page,...rest] = hash.split('/'), value = rest.join('/');
    drawNav(page,value);
    app.classList.toggle('graph-page',page === 'graph');
    try {
      const snapshot = C.readLibrary(localStorage);
      if (page === 'home') home(snapshot.records);
      else if (page === 'save' || page === 'edit') editor(snapshot,page === 'edit' ? value : null,page === 'save' ? value : '');
      else if (page === 'details') details(snapshot.records,value,snapshot);
      else if (page === 'welcome') welcome();
      else if (page === 'tour') { app.innerHTML = ''; setTimeout(() => window.HiveMindTour?.start(),0); }
      else if (page === 'account') cleanup = window.HiveMindAccount.mountAccount({root:app,view:value});
      else if (page === 'reset') { const stop = window.HiveMindAccount.mountReset({root:app,token:value}); cleanup = () => stop.then(fn => fn?.()); }
      else if (page === 'verify') { const stop = window.HiveMindAccount.mountVerify({root:app,token:value}); cleanup = () => stop.then(fn => fn?.()); }
      else if (page === 'import') cleanup = window.HiveMindImport.mountImport({root:app,snapshot,onDone:message => { savedNotice = message; if (location.hash === '#library') render(); else location.hash = '#library'; }});
      else if (page === 'mind') {
        // Overview and Projects are the guided flow; the older PARA pages stay reachable by direct link.
        cleanup = (['','projects'].includes(value) || /^(project|area)\//.test(value) ? window.mountResearch({root:app,snapshot,view:value}) : window.mountSecondMind({root:app,snapshot,view:value,renderCard:card}));
      } else if (page === 'search') {
        app.innerHTML = head('Search Results','Find saved research by the context you remember.',false) + '<section id="search-workspace"></section>';
        cleanup = window.attachSemanticSearch({query:value,records:snapshot.records,renderCard:card,root:app.querySelector('#search-workspace')});
        document.getElementById('global-query').value = value;
      } else if (page === 'graph') {
        app.innerHTML = head('Knowledge Graph','Explore how your saved sources connect, and where to look next.',false) + '<section id="knowledge-workspace"></section>';
        cleanup = window.mountKnowledgeGraph({records:snapshot.records,root:app.querySelector('#knowledge-workspace')});
      } else library(snapshot.records);
    } catch (error) { app.innerHTML = head('Library unavailable','Your stored data has not been cleared or replaced.',false) + `<p class="notice error" role="alert">${esc(error.message)}</p>`; }
    // A brand-new account is asked once whether it wants a tour.
    if (page === 'home' && window.HiveMindAccount?.user?.tourPending) window.HiveMindTour?.offer();
    savedNotice = '';
    app.focus({preventScroll:true});
  }
  document.getElementById('tour-start')?.addEventListener('click',() => window.HiveMindTour?.start());
  document.querySelector('.skip-link').addEventListener('click',event => { event.preventDefault(); app.focus(); });
  document.getElementById('global-search').addEventListener('submit',event => {
    event.preventDefault(); const value = event.currentTarget.elements.namedItem('query').value;
    const input = event.currentTarget.elements.namedItem('query');
    input.setCustomValidity(C.queryIssue(value)); if (!input.reportValidity()) return;
    const next = searchOrSave(value);
    if (location.hash === next) render(); else location.hash = next;
  });
  document.getElementById('global-query').addEventListener('input',event => event.target.setCustomValidity(''));
  window.addEventListener('hashchange',render);
  // Invalidate stale search snapshots without auto-saving or silently losing a dirty form.
  window.addEventListener('storage',event => {
    if (event.key !== C.KEY) return;
    cleanup?.(); cleanup = null;
    const warning = document.createElement('p'); warning.className = 'notice'; warning.setAttribute('role','alert');
    warning.textContent = 'Your library changed in another tab. Reload before saving or searching. Unsaved form text is still here.'; app.prepend(warning);
  });
  // A first-time visitor who is not signed in sees the welcome choices before anything else.
  // The bare address always starts at the welcome page for anyone who is not signed in. Signed-in users go to search.
  async function start() {
    const account = window.HiveMindAccount;
    if (location.hash && location.hash !== '#') { render(); return; }
    app.innerHTML = '<p class="help" role="status">Loading…</p>';
    await Promise.race([account?.ready?.(), new Promise(resolve => setTimeout(resolve,2000))]);
    if (account?.available && !account.user) location.hash = '#welcome'; else render();
  }
  start();
})();
