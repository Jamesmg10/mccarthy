/* AI chat sidebar. Answers come from the signed-in user's own saved sources, with citations. */
(function (root) {
  'use strict';
  const C = root.HiveMindCore, esc = C.escapeHTML;
  const panel = document.getElementById('chat-panel'), toggle = document.getElementById('chat-toggle');
  if (!panel || !toggle) return;
  const suggestions = ['What themes run through my library?', 'Which of my sources connect to each other in surprising ways?', 'What should I read or save next?', 'Summarize what I know about sleep and learning.'];
  let messages = [], busy = false, historyLoaded = false, error = '';
  const account = () => root.HiveMindAccount;
  const signedIn = () => !!account()?.user;

  function bubble(m) {
    const byNumber = new Map((m.sources || []).map(s => [s.n, s]));
    const text = esc(m.content).replace(/\[S(\d{1,2})\]/g, (whole, n) => {
      const s = byNumber.get(Number(n));
      return s ? `<a class="cite" href="#details/${encodeURIComponent(s.id)}" title="${esc(s.title)}">${n}</a>` : whole;
    });
    const list = m.role === 'assistant' && m.sources?.length
      ? `<details class="chat-sources"><summary>${m.sources.length} source${m.sources.length === 1 ? '' : 's'} searched</summary><ol>${m.sources.map(s => `<li><a href="#details/${encodeURIComponent(s.id)}">${esc(s.title)}</a>${s.cited ? ' · cited' : ''}</li>`).join('')}</ol></details>` : '';
    return `<div class="chat-message ${m.role}"><p>${text}</p>${list}</div>`;
  }
  function draw() {
    const out = signedIn() ? '' : '<p class="notice">Log in to chat with your saved sources. <a href="#account">Log in / Sign up</a></p>';
    panel.innerHTML = `<div class="chat-head"><h2>Ask your library</h2><div class="actions"><button type="button" class="secondary" data-chat="clear" ${messages.length ? '' : 'disabled'}>Clear</button><button type="button" class="secondary" data-chat="close" aria-label="Close chat">✕</button></div></div>
      <div class="chat-log" role="log" aria-live="polite" tabindex="0">${out}${messages.length ? messages.map(bubble).join('') : (signedIn() ? `<p class="help">Answers use only your saved notes and summaries and cite them. Try:</p><div class="chat-suggestions">${suggestions.map(s => `<button type="button" class="secondary" data-chat="suggest">${esc(s)}</button>`).join('')}</div>` : '')}${busy ? '<p class="chat-thinking">Thinking…</p>' : ''}${error ? `<p class="notice error" role="alert">${esc(error)}</p>` : ''}</div>
      <form class="chat-form" novalidate><label class="sr" for="chat-input">Ask about your saved sources</label><textarea id="chat-input" rows="2" maxlength="1000" placeholder="Ask about your saved research…" ${signedIn() ? '' : 'disabled'}></textarea><button type="submit" ${signedIn() && !busy ? '' : 'disabled'}>Send</button></form>`;
    const log = panel.querySelector('.chat-log'); log.scrollTop = log.scrollHeight;
  }
  async function loadHistory() {
    if (historyLoaded || !signedIn()) return;
    historyLoaded = true;
    try { const result = await account().request('/api/ai/chat'); if (result.ok) messages = result.data.messages || []; } catch { /* history is optional */ }
    draw();
  }
  async function send(text, focusId) {
    text = String(text || '').trim(); if (!text || busy || !signedIn()) return;
    error = ''; busy = true; messages.push({ role: 'user', content: text }); draw();
    const history = messages.slice(0, -1).slice(-6).map(({ role, content }) => ({ role, content }));
    try {
      const result = await account().request('/api/ai/chat', { method: 'POST', body: { message: text, history, focusId } });
      if (!result.ok) throw new Error(result.data?.error || 'Chat is unavailable right now.');
      messages.push({ role: 'assistant', content: result.data.answer, sources: result.data.sources });
    } catch (e) { error = e.message; messages.pop(); }
    busy = false; draw(); panel.querySelector('#chat-input')?.focus();
  }
  function open(options = {}) {
    panel.hidden = false; document.body.classList.add('chat-open'); toggle.setAttribute('aria-expanded', 'true');
    draw(); loadHistory();
    if (options.prompt) send(options.prompt, options.focusId); else panel.querySelector('#chat-input')?.focus();
  }
  function close() { panel.hidden = true; document.body.classList.remove('chat-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }

  toggle.addEventListener('click', () => (panel.hidden ? open() : close()));
  panel.addEventListener('click', async event => {
    const action = event.target.closest('[data-chat]')?.dataset.chat;
    if (action === 'close') close();
    else if (action === 'suggest') send(event.target.textContent);
    else if (action === 'clear') { await account().request('/api/ai/chat', { method: 'DELETE' }).catch(() => {}); messages = []; error = ''; draw(); }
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
    if (!wasSignedIn) { messages = []; historyLoaded = false; }
    if (!panel.hidden) { draw(); loadHistory(); }
  });
  root.HiveMindChat = Object.freeze({ open, close });
})(globalThis);
