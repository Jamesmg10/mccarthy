/* Account login and cross-device persistence. The browser copy of the library is a cache of the
   signed-in user's server copy; guest bookmarks stay local and are merged in on login. */
(function (root) {
  'use strict';
  const C = root.HiveMindCore, esc = C.escapeHTML;
  const OWNER_KEY = 'mccarthy-account-owner', REV_KEY = 'mccarthy-account-revision', GUEST_KEY = 'mccarthy-guest-ok';
  const stamp = r => r.updatedAt || r.secondMind?.updatedAt || r.createdAt || '';
  const listeners = new Set();
  const state = { user: null, available: false, sync: 'idle', ready: false };
  let timer = null, flushing = null, dirty = false, readyResolve;
  const readyPromise = new Promise(resolve => { readyResolve = resolve; });

  /** Server records first; local-only records are added; a shared id keeps the later edit. */
  function mergeRecords(server, local, { byUrl = false } = {}) {
    const result = server.map(r => ({ ...r })), index = new Map(result.map((r, i) => [r.id, i]));
    const urls = new Set(result.map(r => r.url));
    for (const record of local) {
      if (index.has(record.id)) {
        const i = index.get(record.id);
        if (stamp(record) >= stamp(result[i])) result[i] = { ...record };
      } else if (!(byUrl && urls.has(record.url))) { index.set(record.id, result.length); urls.add(record.url); result.push({ ...record }); }
    }
    return result;
  }
  const R = () => root.HiveMindResearch;
  const readResearch = () => { try { return R().read(localStorage).doc; } catch { return R().empty(); } };
  const writeResearch = doc => localStorage.setItem(R().KEY, JSON.stringify(doc));
  const readLocal = () => { try { return C.readLibrary(localStorage).records; } catch { return []; } };
  const writeLocal = records => localStorage.setItem(C.KEY, JSON.stringify(records));
  const revision = () => Number(localStorage.getItem(REV_KEY)) || 0;
  const emit = () => listeners.forEach(fn => fn(state));
  const setSync = value => { state.sync = value; emit(); };
  const rerender = () => root.dispatchEvent(new Event('hashchange'));

  async function request(path, { method = 'GET', body } = {}) {
    const response = await fetch(path, { method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await response.json(); } catch { /* non-JSON means the function layer is absent */ }
    return { status: response.status, ok: response.ok, data };
  }

  async function flush() {
    if (!state.user) return;
    if (flushing) { await flushing; }
    flushing = (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        let result;
        try { result = await request('/api/library', { method: 'PUT', body: { baseRevision: revision(), records: readLocal(), research: readResearch() } }); }
        catch { setSync('error'); return; }
        if (result.ok) { localStorage.setItem(REV_KEY, String(result.data.revision)); dirty = false; setSync('saved'); return; }
        if (result.status === 409 && result.data?.library) {
          writeLocal(mergeRecords(result.data.library.records, readLocal()));
          writeResearch(R().merge(result.data.library.research, readResearch()));
          localStorage.setItem(REV_KEY, String(result.data.library.revision)); continue;
        }
        if (result.status === 401) { state.user = null; setSync('idle'); return; }
        setSync('error'); return;
      }
      setSync('error');
    })();
    try { await flushing; } finally { flushing = null; }
  }
  function queueSync() {
    if (!state.user) return;
    dirty = true; clearTimeout(timer); setSync('saving');
    timer = setTimeout(flush, 700);
  }

  /** Pushes pending changes now, so server-side AI sees what was just saved. Does nothing when nothing changed. */
  async function flushNow() { clearTimeout(timer); if (dirty) await flush(); }

  async function adopt(user) {
    state.user = user;
    const owner = localStorage.getItem(OWNER_KEY);
    // A cache left by a different account must never be merged into this one.
    const guest = owner && owner !== user.id ? [] : readLocal();
    const result = await request('/api/library');
    if (!result.ok) { setSync('error'); return; }
    const merged = mergeRecords(result.data.records, guest, { byUrl: !owner });
    const mergedResearch = R().merge(result.data.research, owner && owner !== user.id ? R().empty() : readResearch());
    writeLocal(merged); writeResearch(mergedResearch);
    localStorage.setItem(OWNER_KEY, user.id); localStorage.setItem(REV_KEY, String(result.data.revision));
    const changed = JSON.stringify(merged) !== JSON.stringify(result.data.records) ||
      JSON.stringify(mergedResearch) !== JSON.stringify(R().merge(result.data.research, R().empty()));
    if (changed) await flush(); else setSync('saved');
  }

  async function submit(action, email, password) {
    const result = await request(`/api/auth/${action}`, { method: 'POST', body: { email, password } });
    if (!result.ok) throw new Error(result.data?.error || 'Account service unavailable.');
    await adopt(result.data.user); rerender();
  }
  async function logout() {
    clearTimeout(timer); await flush();
    await request('/api/auth/logout', { method: 'POST', body: {} });
    // Bookmarks stay in the account; the shared-browser cache is removed.
    for (const key of [C.KEY, R().KEY, OWNER_KEY, REV_KEY, GUEST_KEY]) localStorage.removeItem(key);
    state.user = null; setSync('idle'); go('#welcome');
  }
  function go(hash) { if (root.location.hash === hash) rerender(); else root.location.hash = hash; }
  function continueAsGuest() { localStorage.setItem(GUEST_KEY, '1'); go('#home'); }
  async function init() {
    try {
      const result = await request('/api/auth/me');
      state.available = result.ok && result.data && 'user' in result.data;
      if (state.available && result.data.user) await adopt(result.data.user);
    } catch { state.available = false; }
    state.ready = true; emit(); readyResolve();
    if (state.user || root.location.hash.startsWith('#account')) rerender();
  }

  const statusText = { saving: 'Saving…', saved: 'Saved to your account', error: 'Offline — will retry', idle: '' };
  function drawSlot() {
    const slot = document.getElementById('account-slot'); if (!slot) return;
    if (!state.available) { slot.innerHTML = state.ready ? '<span class="account-note">Saved on this device</span>' : ''; return; }
    slot.innerHTML = state.user
      ? `<span class="account-email">${esc(state.user.email)}</span><span class="sync-status" role="status">${esc(statusText[state.sync])}</span><button type="button" class="secondary" data-account="logout">Log out</button>`
      : '<p class="account-note">Browsing as a guest. Bookmarks stay on this device.</p><a class="button" href="#account/signup">Create account</a><a class="button secondary" href="#account/login">Log in</a>';
  }

  /** Log in and sign up share one simple form; `view` chooses which one is shown. */
  function mountAccount({ root: host, view = '' }) {
    const head = (title, text) => `<div class="page-head"><div><h1>${esc(title)}</h1>${text ? `<p>${esc(text)}</p>` : ''}</div></div>`;
    if (!state.available) {
      host.innerHTML = head('Account', 'Accounts need the hosted site. Your bookmarks are saved in this browser.');
      return () => {};
    }
    if (state.user) {
      host.innerHTML = head('You are signed in', state.user.email) + `<div class="card"><p>Your bookmarks and research are saved to your account. Log out and back in on any device and they will be here.</p><div class="actions"><a class="button" href="#home">Start searching</a><button type="button" class="secondary" data-account="logout">Log out</button></div></div>`;
      return () => {};
    }
    const signup = view === 'signup';
    host.innerHTML = head(signup ? 'Create your account' : 'Log in', signup ? 'Keep your bookmarks and research with you on any device, and unlock AI search and chat. Bookmarks you saved as a guest are added to your account.' : 'Welcome back. Your bookmarks will be right where you left them.') +
      `<form id="account-form" class="card editor" novalidate><div class="field"><label for="account-email">Email</label><input id="account-email" type="email" autocomplete="email" required maxlength="254"></div>
      <div class="field"><label for="account-password">Password <span class="muted">(8 or more characters)</span></label><input id="account-password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="8" maxlength="200"></div>
      <div id="account-error" role="alert"></div><div class="actions"><button type="submit" value="${signup ? 'signup' : 'login'}">${signup ? 'Create account' : 'Log in'}</button></div>
      ${signup ? '<p class="help">No email confirmation is needed yet. Do not reuse an important password on this prototype.</p>' : ''}</form>
      <p class="auth-switch">${signup ? 'Already have an account? <a href="#account/login">Log in</a>' : 'New to HiveMind? <a href="#account/signup">Create an account</a>'} · <button type="button" class="link-button" data-account="guest">Continue as guest</button></p>`;
    const form = host.querySelector('#account-form'), error = host.querySelector('#account-error');
    host.querySelector('#account-email').focus();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]'); button.disabled = true; error.textContent = '';
      try { await submit(signup ? 'signup' : 'login', form.elements['account-email'].value, form.elements['account-password'].value); root.location.hash = '#home'; }
      catch (e) { error.innerHTML = `<p class="notice error">${esc(e.message)}</p>`; button.disabled = false; }
    });
    return () => {};
  }

  listeners.add(drawSlot);
  root.HiveMindAccount = {
    mergeRecords, queueSync, flushNow, init, mountAccount, request, logout, continueAsGuest, GUEST_KEY, ready: () => readyPromise,
    get user() { return state.user; }, get available() { return state.available; },
    onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('click', event => {
      if (event.target.closest?.('[data-account="logout"]')) logout();
      else if (event.target.closest?.('[data-account="guest"]')) continueAsGuest();
    });
    root.addEventListener('online', () => { if (state.sync === 'error') flush(); });
    init();
  }
})(globalThis);
