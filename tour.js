/* First-time offer and a step-by-step tour. A spotlight highlights each part of the app with a short explanation. */
(function (root) {
  'use strict';
  const STEPS = [
    { target: '.home-search', title: 'Search by what you remember', text: 'Describe an article, idea or feeling instead of its title. Paste a link here and HiveMind starts saving it instead.' },
    { target: '.add-bookmark', title: 'Add a bookmark', text: 'Paste a link. Only the link is required. When you are signed in, AI can read the page and fill in the title, note and tags for you.' },
    { target: '[data-section="library"]', title: 'My Bookmarks', text: 'Everything you have saved. Import browser bookmarks or a file here, or load the sample library to see HiveMind with some content.' },
    { target: '[data-section="research"]', title: 'My Research', text: 'Turn bookmarks into focused work: create a project, add areas, gather suggested bookmarks as resources, and archive what you are done with.' },
    { target: '[data-section="thoughts"]', title: 'My Thoughts', text: 'The knowledge graph shows how your bookmarks connect. Dashed links are AI suggestions, each with a short reason.' },
    { target: '#chat-toggle', title: 'Ask AI', text: 'Ask how HiveMind works, or ask about your own bookmarks. Answers cite the bookmarks they came from.' },
    { target: '#account-slot', title: 'Your account', text: 'Your bookmarks and research are saved here and follow you to any device. Log out any time and they will be waiting.' }
  ];
  let layer = null, index = 0, returnFocus = null, offered = false;
  const account = () => root.HiveMindAccount;
  const visible = el => !!el && el.getClientRects().length > 0;

  function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; }
  function button(label, className, onClick) { const b = el('button', className, label); b.type = 'button'; b.addEventListener('click', onClick); return b; }
  function close(markSeen = true) {
    layer?.remove(); layer = null; document.removeEventListener('keydown', onKey); window.removeEventListener('resize', place);
    if (markSeen) account()?.markTourSeen?.();
    returnFocus?.focus?.(); returnFocus = null;
  }
  function onKey(event) {
    if (!layer) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (layer.dataset.mode === 'steps' && event.key === 'ArrowRight') { event.preventDefault(); go(1); }
    else if (layer.dataset.mode === 'steps' && event.key === 'ArrowLeft') { event.preventDefault(); go(-1); }
    else if (event.key === 'Tab') { // keep focus inside the dialog
      const items = [...layer.querySelectorAll('button:not([disabled]),a[href]')]; if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }

  function buildLayer(mode) {
    close(false);
    returnFocus = document.activeElement;
    layer = el('div', 'tour-layer'); layer.dataset.mode = mode;
    document.body.append(layer);
    document.addEventListener('keydown', onKey);
    return layer;
  }

  /** Asks once whether a brand-new account wants a tour. Either answer ends the first-time prompt. */
  function offer() {
    if (offered || layer) return; offered = true;
    buildLayer('offer'); layer.classList.add('tour-dim');
    const card = el('div', 'tour-card tour-offer'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', 'tour-title');
    const title = el('h2', '', 'Welcome to HiveMind'); title.id = 'tour-title';
    const actions = el('div', 'actions');
    const yes = button('Take the tour', '', () => { account()?.markTourSeen?.(); start(); });
    actions.append(yes, button('Maybe later', 'secondary', () => close()));
    card.append(title, el('p', '', 'Would you like a quick tour? It takes about a minute and shows where everything is. You can take it again any time from the sidebar.'), actions);
    layer.append(card); yes.focus();
  }

  function place() {
    if (!layer || layer.dataset.mode !== 'steps') return;
    const step = STEPS[index], target = document.querySelector(step.target), spot = layer.querySelector('.tour-spot'), card = layer.querySelector('.tour-card');
    const margin = 14, w = card.offsetWidth, h = card.offsetHeight, vw = innerWidth, vh = innerHeight;
    if (!visible(target)) { spot.hidden = true; layer.classList.add('tour-dim'); card.style.left = `${Math.max(margin, (vw - w) / 2)}px`; card.style.top = `${Math.max(margin, (vh - h) / 2)}px`; return; }
    layer.classList.remove('tour-dim'); spot.hidden = false;
    const r = target.getBoundingClientRect(), pad = 6;
    Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const options = [{ x: r.right + 16, y: r.top }, { x: r.left, y: r.bottom + 16 }, { x: r.left, y: r.top - h - 16 }, { x: r.left - w - 16, y: r.top }];
    const fits = o => o.x >= margin && o.y >= margin && o.x + w <= vw - margin && o.y + h <= vh - margin;
    const pick = options.find(fits) || { x: Math.min(Math.max(margin, r.left), vw - w - margin), y: r.top + r.height / 2 < vh / 2 ? vh - h - margin : margin };
    card.style.left = `${pick.x}px`; card.style.top = `${pick.y}px`;
  }

  function render() {
    const step = STEPS[index], last = index === STEPS.length - 1;
    layer.replaceChildren();
    const spot = el('div', 'tour-spot'); spot.hidden = true;
    const card = el('div', 'tour-card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', 'tour-title'); card.setAttribute('aria-describedby', 'tour-text');
    const title = el('h2', '', step.title); title.id = 'tour-title';
    const text = el('p', '', step.text); text.id = 'tour-text';
    const actions = el('div', 'actions tour-actions');
    const back = button('Back', 'secondary', () => go(-1)); back.disabled = index === 0;
    const next = button(last ? 'Done' : 'Next', '', () => (last ? close() : go(1)));
    actions.append(back, next);
    const foot = el('div', 'tour-foot');
    foot.append(el('span', 'tour-progress', `Step ${index + 1} of ${STEPS.length}`), button('Skip tour', 'link-button', () => close()));
    card.append(title, text, actions, foot);
    layer.append(spot, card);
    const target = document.querySelector(step.target);
    if (visible(target)) target.scrollIntoView({ block: 'center', inline: 'nearest' });
    place(); next.focus();
  }
  function go(delta) { index = Math.min(STEPS.length - 1, Math.max(0, index + delta)); render(); }

  /** Starts from the first step. Works from any page by moving to the search home first. */
  async function start() {
    if (location.hash !== '#home') {
      location.hash = '#home';
      for (let i = 0; i < 30 && !document.querySelector('.home-search'); i++) await new Promise(resolve => setTimeout(resolve, 50));
    }
    index = 0; buildLayer('steps'); window.addEventListener('resize', place); render();
  }

  root.HiveMindTour = Object.freeze({ offer, start, steps: STEPS });
})(globalThis);
