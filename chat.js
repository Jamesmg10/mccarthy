/* Ask HiveMind: a guide to the app for everyone, and an AI chat over saved bookmarks for signed-in users.
   Guests get answers from the built-in guide (app-guide.json), so no login or AI cost is needed to learn the app. */
(function (root) {
  'use strict';
  const C = root.HiveMindCore, esc = C.escapeHTML;
  const panel = document.getElementById('chat-panel'), toggle = document.getElementById('chat-toggle');
  if (!panel || !toggle) return;
  const appChips = ['What is HiveMind?', 'How do I get started?', 'How do I add a bookmark?', 'How does My Research work?'];
  const bookmarkChips = ['What themes run through my library?', 'What should I read or save next?'];
  const STOP = new Set(['the', 'and', 'for', 'are', 'can', 'you', 'how', 'what', 'does', 'this', 'that', 'with', 'from', 'about', 'into', 'your', 'have', 'has', 'was', 'not', 'but', 'its', 'any', 'get', 'use', 'where', 'who', 'why', 'when', 'will', 'tell', 'show', 'please', 'me', 'my', 'is', 'it', 'to', 'of', 'in', 'on', 'do', 'a', 'an', 'i']);
  let messages = [], busy = false, historyLoaded = false, error = '', guide = null;
  const account = () => root.HiveMindAccount;
  const signedIn = () => !!account()?.user;
  const tokens = text => (String(text).toLowerCase().match(/[a-z]{2,}/g) || []).filter(word => !STOP.has(word));

  async function loadGuide() {
    if (guide) return guide;
    try { guide = await (await fetch('./app-guide.json')).json(); } catch { guide = { routes: [], entries: [] }; }
    return guide;
  }
  const actionsFor = ids => (ids || []).map(id => guide.routes.find(r => r.id === id)).filter(Boolean).map(r => ({ label: r.label, hash: r.hash }));

  /** Best-matching guide entry for a typed question; keyword hits count double. */
  function helpAnswer(text) {
    const asked = new Set(tokens(text));
    let best = null, bestScore = 0;
    for (const entry of guide.entries) {
      const keywords = new Set(entry.keywords), words = new Set(tokens(entry.q));
      let score = 0;
      for (const word of asked) score += (keywords.has(word) ? 2 : 0) + (words.has(word) ? 1 : 0);
      if (score > bestScore) { best = entry; bestScore = score; }
    }
    if (best && bestScore >= 2) return { content: best.a, actions: actionsFor(best.go) };
    return { content: 'I am not sure about that one. I can explain what HiveMind is, how to add or import bookmarks, how search works, how My Research projects and the knowledge graph work, and what an account adds. Create a free account to ask the AI assistant questions about your own bookmarks.', actions: actionsFor(['signup', 'login']) };
  }

  function bubble(m) {
    const byNumber = new Map((m.sources || []).map(s => [s.n, s]));
    const text = esc(m.content).replace(/\[S(\d{1,2})\]/g, (whole, n) => {
      const s = byNumber.get(Number(n));
      return s ? `<a class="cite" href="#details/${encodeURIComponent(s.id)}" title="${esc(s.title)}">${n}</a>` : whole;
    });
    const list = m.role === 'assistant' && m.sources?.length
      ? `<details class="chat-sources"><summary>${m.sources.length} source${m.sources.length === 1 ? '' : 's'} searched</summary><ol>${m.sources.map(s => `<li><a href="#details/${encodeURIComponent(s.id)}">${esc(s.title)}</a>${s.cited ? ' · cited' : ''}</li>`).join('')}</ol></details>` : '';
    const actions = m.role === 'assistant' && m.actions?.length
      ? `<div class="chat-actions">${m.actions.map(a => `<a class="button secondary" href="${esc(a.hash)}">${esc(a.label)}</a>`).join('')}</div>` : '';
    return `<div class="chat-message ${m.role}"><p>${text}</p>${list}${actions}</div>`;
  }
  const chips = list => `<div class="chat-suggestions">${list.map(s => `<button type="button" class="secondary" data-chat="suggest">${esc(s)}</button>`).join('')}</div>`;
  function intro() {
    if (signedIn()) return `<p class="help">Ask me how HiveMind works, or ask about your saved bookmarks. Answers about your bookmarks cite them.</p>${chips(appChips)}${chips(bookmarkChips)}`;
    return `<p class="help">Hi, I am the HiveMind guide. Ask me what HiveMind is or how to do something.</p>${chips(appChips)}
      <div class="notice"><strong>Want AI answers about your own bookmarks?</strong><p>Create a free account to chat with your saved research and search by meaning.</p><div class="actions"><a class="button" href="#account/signup">Create account</a><a class="button secondary" href="#account/login">Log in</a></div></div>`;
  }
  function draw() {
    panel.innerHTML = `<div class="chat-head"><h2>Ask HiveMind</h2><div class="actions"><button type="button" class="secondary" data-chat="clear" ${messages.length ? '' : 'disabled'}>Clear</button><button type="button" class="secondary" data-chat="close" aria-label="Close chat">✕</button></div></div>
      <div class="chat-log" role="log" aria-live="polite" tabindex="0">${messages.length ? messages.map(bubble).join('') : intro()}${busy ? '<p class="chat-thinking">Thinking…</p>' : ''}${error ? `<p class="notice error" role="alert">${esc(error)}</p>` : ''}</div>
      <form class="chat-form" novalidate><label class="sr" for="chat-input">Ask a question</label><textarea id="chat-input" rows="2" maxlength="1000" placeholder="${signedIn() ? 'Ask about HiveMind or your bookmarks…' : 'Ask how HiveMind works…'}"></textarea><button type="submit" ${busy ? 'disabled' : ''}>Send</button></form>`;
    const log = panel.querySelector('.chat-log'); log.scrollTop = log.scrollHeight;
  }
  async function loadHistory() {
    if (historyLoaded || !signedIn()) return;
    historyLoaded = true;
    try { const result = await account().request('/api/ai/chat'); if (result.ok) messages = result.data.messages || []; } catch { /* history is optional */ }
    draw();
  }
  async function send(text, focusId) {
    text = String(text || '').trim(); if (!text || busy) return;
    error = ''; messages.push({ role: 'user', content: text });
    if (!signedIn()) { await loadGuide(); messages.push({ role: 'assistant', ...helpAnswer(text) }); draw(); panel.querySelector('#chat-input')?.focus(); return; }
    busy = true; draw();
    const history = messages.slice(0, -1).slice(-6).map(({ role, content }) => ({ role, content }));
    try {
      const result = await account().request('/api/ai/chat', { method: 'POST', body: { message: text, history, focusId } });
      if (!result.ok) throw new Error(result.data?.error || 'Chat is unavailable right now.');
      messages.push({ role: 'assistant', content: result.data.answer, sources: result.data.sources, actions: result.data.actions });
    } catch (e) { error = e.message; messages.pop(); }
    busy = false; draw(); panel.querySelector('#chat-input')?.focus();
  }
  function open(options = {}) {
    panel.hidden = false; document.body.classList.add('chat-open'); toggle.setAttribute('aria-expanded', 'true');
    draw(); loadHistory(); loadGuide();
    if (options.prompt) send(options.prompt, options.focusId); else panel.querySelector('#chat-input')?.focus();
  }
  function close() { panel.hidden = true; document.body.classList.remove('chat-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }

  toggle.addEventListener('click', () => (panel.hidden ? open() : close()));
  panel.addEventListener('click', async event => {
    const action = event.target.closest('[data-chat]')?.dataset.chat;
    if (action === 'close') close();
    else if (action === 'suggest') send(event.target.textContent);
    else if (action === 'clear') { if (signedIn()) await account().request('/api/ai/chat', { method: 'DELETE' }).catch(() => {}); messages = []; error = ''; draw(); }
  });
  panel.addEventListener('submit', event => {
    event.preventDefault(); const input = panel.querySelector('#chat-input'), value = input.value; input.value = ''; send(value);
  });
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && event.target.id === 'chat-input') { event.preventDefault(); panel.querySelector('.chat-form').requestSubmit(); }
    if (event.key === 'Escape') close();
  });
  // Sync-status changes must not redraw the panel and wipe a half-typed question.
  let wasSignedIn = false;
  account()?.onChange(() => {
    if (signedIn() === wasSignedIn) return;
    wasSignedIn = signedIn();
    messages = []; historyLoaded = false;
    if (!panel.hidden) { draw(); loadHistory(); }
  });
  root.HiveMindChat = Object.freeze({ open, close, helpAnswer: text => helpAnswer(text), loadGuide });
})(globalThis);
