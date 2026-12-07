/* Account login and cross-device persistence. The browser copy of the library is a cache of the
   signed-in user's server copy; guest bookmarks stay local and are merged in on login. */
(function (root) {
  'use strict';
  const C = root.HiveMindCore, esc = C.escapeHTML;
  const OWNER_KEY = 'mccarthy-account-owner', REV_KEY = 'mccarthy-account-revision';
  const stamp = r => r.updatedAt || r.secondMind?.updatedAt || r.createdAt || '';
  const listeners = new Set();
  const state = { user: null, available: false, verification: false, email: false, sync: 'idle', ready: false };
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
    if (!result.ok) throw Object.assign(new Error(result.data?.error || 'Account service unavailable.'), { code: result.data?.code });
    if (result.data.pendingVerification) return { pending: true, email: result.data.email || email, emailSent: result.data.emailSent !== false };
    await adopt(result.data.user); rerender(); return { pending: false };
  }
  const resendLink = email => request('/api/auth/resend', { method: 'POST', body: { email } });
  async function logout() {
    clearTimeout(timer); await flush();
    await request('/api/auth/logout', { method: 'POST', body: {} });
    // Bookmarks stay in the account; the shared-browser cache is removed.
    for (const key of [C.KEY, R().KEY, OWNER_KEY, REV_KEY]) localStorage.removeItem(key);
    state.user = null; setSync('idle'); go('#welcome');
  }
  function go(hash) { if (root.location.hash === hash) rerender(); else root.location.hash = hash; }
  /** Clears the first-time tour prompt for this account, here and on the server. */
  async function markTourSeen() {
    if (!state.user) return;
    state.user.tourPending = false;
    try { await request('/api/auth/tour', { method: 'POST', body: {} }); } catch { /* the prompt just shows again next time */ }
  }
  function continueAsGuest() { go('#home'); }
  async function init() {
    try {
      const result = await request('/api/auth/me');
      state.available = result.ok && result.data && 'user' in result.data;
      state.verification = !!result.data?.verification; state.email = !!result.data?.email;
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

  /** Shown after signup when the account must be confirmed by email. */
  function checkEmail(host, { email, emailSent }) {
    host.innerHTML = `<div class="page-head"><div><h1>Check your email</h1><p>We sent a confirmation link to <strong>${esc(email)}</strong>. Open it to finish creating your account. The link works once and expires in 24 hours.</p></div></div>
      <div class="card">${emailSent ? '' : '<p class="notice error" role="alert">We could not send the email just now. Use the button below to try again.</p>'}
      <p class="help">Nothing there? Check your spam folder, then request a new link.</p>
      <div class="actions"><button type="button" id="resend-now" class="secondary">Send the link again</button><a class="button secondary" href="#account/signup">Use a different email</a></div>
      <p class="help" id="resend-status" role="status"></p></div>
      <p class="auth-switch"><button type="button" class="link-button" data-account="guest">Continue as guest for now</button></p>`;
    const button = host.querySelector('#resend-now'), status = host.querySelector('#resend-status');
    let wait = 0, timer2 = null;
    const tick = () => { if (!host.isConnected) { clearInterval(timer2); return; } wait--; button.disabled = wait > 0; button.textContent = wait > 0 ? `Send again in ${wait}s` : 'Send the link again'; if (wait <= 0) clearInterval(timer2); };
    button.addEventListener('click', async () => {
      button.disabled = true; await resendLink(email);
      status.textContent = 'If that account is waiting for confirmation, a new link is on its way.';
      wait = 61; clearInterval(timer2); timer2 = setInterval(tick, 1000); tick();
    });
  }

  /** The page the emailed link opens. It confirms with a POST, so a mail scanner that only fetches the URL cannot use up the link. */
  async function mountVerify({ root: host, token }) {
    host.innerHTML = '<div class="page-head"><div><h1>Confirm your email</h1></div></div>';
    let cancelled = false;
    await readyPromise;
    if (cancelled || !host.isConnected) return () => {};
    if (!state.available) { host.innerHTML = '<div class="page-head"><div><h1>Confirmation unavailable</h1><p>Accounts need the hosted site.</p></div></div>'; return () => {}; }
    // Confirming takes a real button press. Mail-protection scanners that open links in a hidden browser
    // would otherwise use up the single-use link before the person ever sees it.
    host.innerHTML = '<div class="page-head"><div><h1>Confirm your email</h1><p>Press the button to finish creating your account.</p></div></div><div class="actions"><button type="button" id="confirm-email">Confirm my email</button></div><div id="confirm-status" role="status"></div>';
    host.querySelector('#confirm-email').addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      const result = await request('/api/auth/verify', { method: 'POST', body: { token } }).catch(() => null);
      if (!host.isConnected) return;
      if (result?.ok) {
        await adopt(result.data.user);
        // No re-render here: the page would run again and try to reuse the single-use link.
        host.innerHTML = '<div class="page-head"><div><h1>Email confirmed</h1><p>Your account is ready and you are signed in.</p></div></div><div class="actions"><a class="button" href="#home">Start searching</a></div>';
      } else if (state.user) {
        host.innerHTML = '<div class="page-head"><div><h1>You are already signed in</h1><p>This link was already used, so your email is confirmed.</p></div></div><div class="actions"><a class="button" href="#home">Start searching</a></div>';
      } else {
        host.innerHTML = `<div class="page-head"><div><h1>This link did not work</h1><p>${esc(result?.data?.error || 'We could not confirm your email. Check your connection and try again.')}</p></div></div><div class="actions"><a class="button" href="#account/login">Log in to get a new link</a></div>`;
      }
    });
    return () => { cancelled = true; };
  }

  /** The page the reset email opens. Like confirmation, it needs a real submit, so a link scanner cannot use it up. */
  async function mountReset({ root: host, token }) {
    await readyPromise;
    if (!host.isConnected) return () => {};
    if (!state.available) { host.innerHTML = '<div class="page-head"><div><h1>Reset unavailable</h1><p>Accounts need the hosted site.</p></div></div>'; return () => {}; }
    host.innerHTML = `<div class="page-head"><div><h1>Choose a new password</h1><p>Pick a password of 8 or more characters. You will be signed in afterwards.</p></div></div>
      <form id="reset-form" class="card editor" novalidate><div class="field"><label for="new-password">New password</label><input id="new-password" type="password" autocomplete="new-password" required minlength="8" maxlength="200"></div>
      <div id="reset-error" role="alert"></div><div class="actions"><button type="submit">Set new password</button></div></form>`;
    const form = host.querySelector('#reset-form'), error = host.querySelector('#reset-error');
    host.querySelector('#new-password').focus();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button'); button.disabled = true; error.textContent = '';
      const result = await request('/api/auth/reset', { method: 'POST', body: { token, password: form.elements['new-password'].value } }).catch(() => null);
      if (!host.isConnected) return;
      if (result?.ok) {
        await adopt(result.data.user);
        host.innerHTML = '<div class="page-head"><div><h1>Password updated</h1><p>You are signed in.</p></div></div><div class="actions"><a class="button" href="#home">Start searching</a></div>';
      } else {
        error.innerHTML = `<p class="notice error">${esc(result?.data?.error || 'We could not reset your password. Check your connection and try again.')}</p>${result?.data?.code === 'invalid_token' ? '<p><a href="#account/forgot">Request a new link</a></p>' : ''}`;
        button.disabled = false;
      }
    });
    return () => {};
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
    if (view === 'forgot') {
      if (!state.email) { host.innerHTML = head('Reset your password', 'Password reset by email is not set up on this site yet.') + '<p class="auth-switch"><a href="#account/login">Back to log in</a></p>'; return () => {}; }
      host.innerHTML = head('Reset your password', 'Enter your email and we will send you a link to choose a new password.') +
        `<form id="forgot-form" class="card editor" novalidate><div class="field"><label for="forgot-email">Email</label><input id="forgot-email" type="email" autocomplete="email" required maxlength="254"></div>
        <div id="forgot-error" role="alert"></div><div class="actions"><button type="submit">Send reset link</button></div></form><p class="auth-switch"><a href="#account/login">Back to log in</a></p>`;
      const form = host.querySelector('#forgot-form');
      host.querySelector('#forgot-email').focus();
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const email = form.elements['forgot-email'].value.trim(), button = form.querySelector('button'); button.disabled = true;
        const result = await request('/api/auth/forgot', { method: 'POST', body: { email } }).catch(() => null);
        if (!result?.ok) { host.querySelector('#forgot-error').innerHTML = `<p class="notice error">${esc(result?.data?.error || 'Enter a valid email address.')}</p>`; button.disabled = false; return; }
        host.innerHTML = head('Check your email', `If an account exists for ${email}, we sent a link to choose a new password. It works once and expires in 1 hour. Check your spam folder too.`) +
          '<p class="auth-switch"><a href="#account/login">Back to log in</a> · <a href="#account/forgot">Send it again</a></p>';
      });
      return () => {};
    }
    const signup = view === 'signup';
    host.innerHTML = head(signup ? 'Create your account' : 'Log in', signup ? 'Keep your bookmarks and research with you on any device, and unlock AI search and chat. Bookmarks you saved as a guest are added to your account.' : 'Welcome back. Your bookmarks will be right where you left them.') +
      `<form id="account-form" class="card editor" novalidate><div class="field"><label for="account-email">Email</label><input id="account-email" type="email" autocomplete="email" required maxlength="254"></div>
      <div class="field"><label for="account-password">Password <span class="muted">(8 or more characters)</span></label><input id="account-password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="8" maxlength="200"></div>
      <div id="account-error" role="alert"></div><div class="actions"><button type="submit" value="${signup ? 'signup' : 'login'}">${signup ? 'Create account' : 'Log in'}</button></div>
      ${signup ? `<p class="help">${state.verification ? 'We will email you a link to confirm your address. ' : ''}Do not reuse an important password on this prototype.</p>` : ''}</form>
      <p class="auth-switch">${signup ? 'Already have an account? <a href="#account/login">Log in</a>' : `New to HiveMind? <a href="#account/signup">Create an account</a>${state.email ? ' · <a href="#account/forgot">Forgot your password?</a>' : ''}`} · <button type="button" class="link-button" data-account="guest">Continue as guest</button></p>`;
    const form = host.querySelector('#account-form'), error = host.querySelector('#account-error');
    host.querySelector('#account-email').focus();
    const unverified = email => {
      error.innerHTML = `<p class="notice error">Please confirm your email first. We sent a link to ${esc(email)}.</p><div class="actions"><button type="button" class="secondary" id="resend-now">Send the link again</button></div><p class="help" id="resend-status" role="status"></p>`;
      host.querySelector('#resend-now').addEventListener('click', async event => {
        event.currentTarget.disabled = true; await resendLink(email);
        host.querySelector('#resend-status').textContent = 'If that account is waiting for confirmation, a new link is on its way. Check your spam folder too.';
      });
    };
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]'), email = form.elements['account-email'].value; button.disabled = true; error.textContent = '';
      try {
        const outcome = await submit(signup ? 'signup' : 'login', email, form.elements['account-password'].value);
        if (outcome.pending) { checkEmail(host, outcome); return; }
        root.location.hash = '#home';
      } catch (e) {
        if (e.code === 'unverified') { unverified(email.trim().toLowerCase()); button.disabled = false; return; }
        error.innerHTML = `<p class="notice error">${esc(e.message)}</p>`; button.disabled = false;
      }
    });
    return () => {};
  }

  listeners.add(drawSlot);
  root.HiveMindAccount = {
    mergeRecords, queueSync, flushNow, init, mountAccount, mountVerify, mountReset, request, logout, continueAsGuest, markTourSeen, ready: () => readyPromise,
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
