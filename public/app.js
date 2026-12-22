// Reading Room, in the browser: peek, page turns, progress, settings.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const root = document.documentElement;
  const body = document.body;

  // ---------- reading settings ----------

  const settingsBtn = $('[data-settings]');
  const settings = $('.settings');
  const dark = matchMedia('(prefers-color-scheme: dark)');

  function applyTheme(choice) {
    localStorage.setItem('rr-theme', choice);
    root.dataset.themeChoice = choice;
    root.dataset.theme = choice === 'night' || (choice === 'auto' && dark.matches) ? 'night' : 'day';
    $$('[data-theme-choice]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === choice)));
  }
  dark.addEventListener?.('change', () => { if ((localStorage.getItem('rr-theme') || 'auto') === 'auto') applyTheme('auto'); });
  applyTheme(localStorage.getItem('rr-theme') || 'auto');

  const SIZES = [0.85, 0.92, 1, 1.08, 1.16, 1.25, 1.35];
  function applySize(step) {
    const cur = parseFloat(localStorage.getItem('rr-size') || '1');
    let i = SIZES.indexOf(cur); if (i < 0) i = 2;
    const next = step === 0 ? 1 : SIZES[Math.max(0, Math.min(SIZES.length - 1, i + step))];
    localStorage.setItem('rr-size', String(next));
    root.style.setProperty('--size', String(next));
  }

  settingsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = settings.hidden;
    settings.hidden = !open;
    settingsBtn.setAttribute('aria-expanded', String(open));
  });
  settings?.addEventListener('click', (e) => {
    e.stopPropagation();
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.themeChoice) applyTheme(t.dataset.themeChoice);
    if (t.dataset.size !== undefined) applySize(Number(t.dataset.size));
  });
  document.addEventListener('click', () => {
    if (settings && !settings.hidden) { settings.hidden = true; settingsBtn.setAttribute('aria-expanded', 'false'); }
  });

  // ---------- the bar steps aside while you read ----------

  const bar = $('.bar');
  let lastY = scrollY;
  const isPage = body.classList.contains('is-page');
  addEventListener('scroll', () => {
    const y = scrollY;
    if (isPage && settings.hidden) {
      if (y > lastY + 6 && y > 120) bar.classList.add('away');
      else if (y < lastY - 6 || y < 60) bar.classList.remove('away');
    }
    lastY = y;
  }, { passive: true });

  // ---------- progress: where you are, and whether you finished ----------

  const page = $('main.page');
  const fill = $('.progress i');
  const fleuron = $('.fleuron');
  let reachedEnd = false;
  let sendTimer = null;

  function fraction() {
    const max = document.documentElement.scrollHeight - innerHeight;
    return max > 0 ? Math.min(1, scrollY / max) : 1;
  }
  function checkEnd() {
    if (!fleuron) return;
    if (fleuron.getBoundingClientRect().top < innerHeight) reachedEnd = true;
  }
  function report(final) {
    if (!page || page.dataset.track !== '1') return;
    const msg = JSON.stringify({ title: page.dataset.title, via: page.dataset.via, scroll: fraction(), done: reachedEnd });
    if (final && navigator.sendBeacon) navigator.sendBeacon('/api/progress', new Blob([msg], { type: 'application/json' }));
    else fetch('/api/progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: msg, keepalive: true }).catch(() => {});
  }
  if (page) {
    const onScroll = () => {
      fill?.style.setProperty('--p', fraction().toFixed(4));
      const wasEnd = reachedEnd;
      checkEnd();
      clearTimeout(sendTimer);
      sendTimer = setTimeout(() => report(false), wasEnd !== reachedEnd ? 0 : 1500);
    };
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('pagehide', () => report(true));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') report(true); });

    const resume = page.dataset.resume;
    const settle = () => {
      if (resume) {
        const max = document.documentElement.scrollHeight - innerHeight;
        scrollTo(0, Math.max(0, parseFloat(resume) * max - innerHeight * 0.15));
      }
      onScroll();
    };
    (document.fonts?.ready || Promise.resolve()).then(() => requestAnimationFrame(settle));
  }

  let closeAsk = null;
  const askEl = $('.ask');

  // ---------- the peek ----------

  const peek = $('.peek');
  const peekBody = $('.peek-body');
  const peekBack = $('.peek-back');
  const peekTrail = $('.peek-trail');
  const scrim = $('.scrim');
  let stack = [];
  let source = null;

  async function load(title) {
    const pageEl = $('.peek-page', peekBody);
    pageEl?.classList.add('loading');
    const res = await fetch('/api/peek?t=' + encodeURIComponent(title));
    if (!res.ok) throw new Error('peek failed');
    const data = await res.json();
    peekBody.innerHTML = data.html;
    peekBody.scrollTop = 0;
    peekBack.hidden = stack.length < 2;
    peekTrail.textContent = stack.length > 1 ? stack.slice(0, -1).join('  ›  ') : '';
  }

  async function openPeek(title, link) {
    if (!peek.classList.contains('on')) {
      stack = [];
      source = link;
      source?.classList.add('is-peeking');
    }
    stack.push(title);
    try {
      await load(title);
    } catch {
      location.href = link?.href || '/p/' + encodeURIComponent(title);
      return;
    }
    if (!peek.classList.contains('on')) {
      scrim.hidden = false;
      requestAnimationFrame(() => { scrim.classList.add('on'); peek.classList.add('on'); });
      peek.setAttribute('aria-hidden', 'false');
      bar.classList.remove('away');
    }
    $('.peek-close').focus({ preventScroll: true });
  }

  function closePeek() {
    if (!peek.classList.contains('on')) return;
    peek.classList.remove('on');
    peek.setAttribute('aria-hidden', 'true');
    if (!$('.ask')?.classList.contains('on')) scrim.classList.remove('on');
    setTimeout(() => { if (!$('.drawer')?.classList.contains('on') && !$('.ask')?.classList.contains('on')) scrim.hidden = true; }, 300);
    source?.classList.remove('is-peeking');
    source?.focus({ preventScroll: true });
    source = null;
    stack = [];
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a.wl[data-peek]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openPeek(a.dataset.peek, a);
  });
  peekBack.addEventListener('click', () => {
    if (stack.length < 2) return;
    stack.pop();
    load(stack[stack.length - 1]).catch(() => {});
  });
  $('.peek-close').addEventListener('click', closePeek);
  scrim.addEventListener('click', () => {
    if (peek.classList.contains('on')) closePeek();
    else closeAsk?.();
  });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (peek.classList.contains('on')) closePeek();
    else closeAsk?.();
  });

  // Pull the sheet down to put it away (narrow screens).
  let pull = null;
  $('.peek-head').addEventListener('touchstart', (e) => { pull = e.touches[0].clientY; }, { passive: true });
  $('.peek-head').addEventListener('touchend', (e) => {
    if (pull !== null && e.changedTouches[0].clientY - pull > 60) closePeek();
    pull = null;
  });

  // ---------- the contents drawer ----------

  const drawer = $('.drawer');
  const drawerBody = $('.drawer-body');
  const contentsBtn = $('[data-contents]');

  // On wide screens a reading page can keep the contents docked as a
  // column beside the text; the choice is remembered (rr-dock), and the
  // head script sets html.docked before first paint so nothing jumps.
  const dockWide = matchMedia('(min-width: 70em)');
  const dockPage = document.body.matches('.is-page, .is-book, .is-path');
  const canDock = () => dockPage && dockWide.matches;
  const docked = () => canDock() && document.documentElement.classList.contains('docked');

  async function fillDrawer() {
    const book = $('main.book');
    const t = page?.dataset.title || '';
    const via = page?.dataset.via || (book ? `book:${book.dataset.book}:-1` : '');
    const res = await fetch(`/api/contents?t=${encodeURIComponent(t)}&via=${encodeURIComponent(via)}`);
    drawerBody.innerHTML = (await res.json()).html;
    const cur = $('[aria-current="page"]', drawerBody);
    if (cur) cur.scrollIntoView({ block: 'center' });
  }
  function setDock(on) {
    document.documentElement.classList.toggle('docked', on);
    try { localStorage.setItem('rr-dock', on ? '1' : '0'); } catch {}
    drawer.setAttribute('aria-hidden', String(!on));
    contentsBtn.setAttribute('aria-expanded', String(on));
    if (on) fillDrawer().catch(() => {});
  }

  async function openDrawer() {
    closePeek();
    closeAsk?.();
    if (canDock()) { setDock(true); return; }
    try { await fillDrawer(); } catch { location.href = '/'; return; }
    scrim.hidden = false;
    requestAnimationFrame(() => { scrim.classList.add('on'); drawer.classList.add('on'); });
    drawer.setAttribute('aria-hidden', 'false');
    contentsBtn.setAttribute('aria-expanded', 'true');
    bar.classList.remove('away');
    $('.drawer-close').focus({ preventScroll: true });
  }
  function closeDrawer() {
    if (docked()) { setDock(false); contentsBtn.focus({ preventScroll: true }); return; }
    if (!drawer.classList.contains('on')) return;
    drawer.classList.remove('on');
    if (!peek.classList.contains('on') && !askEl?.classList.contains('on')) {
      scrim.classList.remove('on');
      setTimeout(() => { if (!peek.classList.contains('on') && !askEl?.classList.contains('on')) scrim.hidden = true; }, 300);
    }
    drawer.setAttribute('aria-hidden', 'true');
    contentsBtn.setAttribute('aria-expanded', 'false');
    contentsBtn.focus({ preventScroll: true });
  }
  contentsBtn?.addEventListener('click', (e) => { e.stopPropagation(); drawer.classList.contains('on') || docked() ? closeDrawer() : openDrawer(); });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-contents-open]')) return;
    e.preventDefault(); e.stopPropagation(); openDrawer();
  });
  $('.drawer-close').addEventListener('click', closeDrawer);
  // The scrim and Esc only put away the overlay, never the docked column.
  scrim.addEventListener('click', () => { if (!docked()) closeDrawer(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !docked()) closeDrawer(); });
  const syncDock = () => {
    const on = docked();
    if (on && drawer.classList.contains('on')) { drawer.classList.remove('on'); scrim.classList.remove('on'); scrim.hidden = true; }
    if (on || !drawer.classList.contains('on')) {
      drawer.setAttribute('aria-hidden', String(!on));
      contentsBtn?.setAttribute('aria-expanded', String(on));
    }
    if (on && !drawerBody.firstChild) fillDrawer().catch(() => {});
  };
  if (contentsBtn) { syncDock(); dockWide.addEventListener('change', syncDock); }
  // Swipe the drawer back to the left to put it away.
  let dx0 = null;
  drawer.addEventListener('touchstart', (e) => { dx0 = e.touches[0].clientX; }, { passive: true });
  drawer.addEventListener('touchend', (e) => {
    if (dx0 !== null && dx0 - e.changedTouches[0].clientX > 70) closeDrawer();
    dx0 = null;
  });

  // ---------- the history chart: hover or tap a week ----------

  const chart = $('.chart-box');
  if (chart) {
    const tip = $('.chart-tip', chart);
    let current = null;
    const show = (g) => {
      if (current) current.classList.remove('on');
      current = g;
      if (!g) { tip.hidden = true; return; }
      g.classList.add('on');
      const [head, ...rest] = g.dataset.tip.split('|');
      tip.innerHTML = '';
      const b = document.createElement('b'); b.textContent = head; tip.append(b);
      for (const r of rest) { const s = document.createElement('span'); s.textContent = r; tip.append(s, document.createElement('br')); }
      const box = chart.getBoundingClientRect();
      const hit = g.querySelector('.hit').getBoundingClientRect();
      tip.hidden = false;
      const half = tip.offsetWidth / 2;
      const x = Math.min(Math.max(hit.left - box.left + hit.width / 2, half), box.width - half);
      tip.style.left = x + 'px';
      tip.style.top = (hit.top - box.top + 24) + 'px';
    };
    chart.addEventListener('pointerover', (e) => { const g = e.target.closest('.col'); if (g) show(g); });
    chart.addEventListener('pointerleave', () => show(null));
    // Tap a day to jump to it in the list.
    chart.addEventListener('click', (e) => {
      const g = e.target.closest('.col');
      const day = g && document.getElementById('d-' + g.dataset.day);
      if (day) day.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // ---------- turning pages: swipe or arrow keys ----------

  function turn(dir) {
    const a = $(dir === 'next' ? 'a[rel="next"]' : 'a[rel="prev"]');
    if (!a) return;
    body.classList.add('turning', 'turning-' + dir);
    report(true);
    setTimeout(() => { location.href = a.href; }, 180);
  }
  // Coming back with the back button: undo the turn.
  addEventListener('pageshow', () => body.classList.remove('turning', 'turning-next', 'turning-prev'));

  if (isPage) {
    let t0 = null;
    addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || peek.classList.contains('on') || drawer.classList.contains('on') || askEl?.classList.contains('on') || e.target.closest('.table-wrap, .shelf')) { t0 = null; return; }
      const t = e.touches[0];
      // Leave the screen edges to the system's own back gesture.
      if (t.clientX < 24 || t.clientX > innerWidth - 24) { t0 = null; return; }
      t0 = { x: t.clientX, y: t.clientY, at: Date.now() };
    }, { passive: true });
    addEventListener('touchend', (e) => {
      if (!t0) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - t0.x;
      const dy = t.clientY - t0.y;
      const quick = Date.now() - t0.at < 700;
      t0 = null;
      if (quick && Math.abs(dx) > 90 && Math.abs(dy) < Math.abs(dx) * 0.4) turn(dx < 0 ? 'next' : 'prev');
    }, { passive: true });
    addEventListener('keydown', (e) => {
      if (e.target.closest('input, textarea') || peek.classList.contains('on') || drawer.classList.contains('on') || askEl?.classList.contains('on') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') turn('next');
      if (e.key === 'ArrowLeft') turn('prev');
    });
  }
  // ---------- the librarian: ask about your notes ----------

  if (askEl) {
    const askBtn = $('[data-ask]');
    const thread = $('.ask-thread', askEl);
    const intro = $('.ask-intro', askEl);
    const form = $('.ask-form', askEl);
    const field = $('textarea', form);
    const sendBtn = $('.ask-send', form);
    const about = $('.ask-about', askEl);
    const newBtn = $('.ask-new', askEl);
    const pageTitle = page?.dataset.title || $('main.book')?.dataset.book || '';
    const KEY = 'rr-ask';
    let convo = [];
    try { convo = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { convo = []; }
    let usePage = !!pageTitle;
    let busy = null;

    const escH = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const link = (t, label) => `<a class="wl" href="/p/${encodeURIComponent(t)}" data-peek="${escH(t)}">${escH(label || t)}</a>`;

    // A little markdown: paragraphs, lists, quotes, emphasis, and [[page]] links.
    // Page titles the model named without brackets become links too.
    function bracket(text, titles) {
      for (const t of [...titles].sort((a, b) => b.length - a.length)) {
        if (t.length < 6) continue;
        const re = new RegExp(`(^|[^\\[|\\p{L}])(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}\\]|])`, 'gu');
        text = text.replace(re, '$1[[$2]]');
      }
      return text;
    }

    function md(text, known) {
      const inline = (s) => escH(s)
        .replace(/\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g, (m, t, alias) => {
          t = t.trim();
          return !known || known.includes(t) ? link(t, alias) : `<span class="dead">${escH(alias || t)}</span>`;
        })
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^\w*])\*([^*\n]+)\*(?=[^\w*]|$)/g, '$1<em>$2</em>');
      const out = [];
      for (const block of text.trim().split(/\n{2,}/)) {
        const lines = block.split('\n');
        if (lines.every(l => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
          out.push('<ul>' + lines.map(l => `<li>${inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>`).join('') + '</ul>');
        } else if (lines.every(l => /^\s*>/.test(l))) {
          out.push(`<blockquote><p>${inline(lines.map(l => l.replace(/^\s*>\s?/, '')).join(' '))}</p></blockquote>`);
        } else if (/^#{1,4}\s/.test(block)) {
          out.push(`<p><strong>${inline(block.replace(/^#{1,4}\s+/, ''))}</strong></p>`);
        } else {
          out.push(`<p>${lines.map(inline).join('<br>')}</p>`);
        }
      }
      return out.join('');
    }

    function sourcesHtml(turn) {
      const items = [...(turn.page ? [turn.page] : []), ...(turn.sources || [])];
      if (!items.length) return '';
      return `<details class="ask-read"><summary>Read ${items.length === 1 ? 'one page' : items.length + ' pages'} for this</summary><ul>` +
        items.map(i => `<li style="--cloth: var(--v-${escH(i.key)})">${link(i.title)}<span>${escH(i.voice)}</span></li>`).join('') +
        '</ul></details>';
    }

    function turnHtml(turn) {
      let a = '';
      if (turn.error) a = `<p class="ask-error">${escH(turn.error)}</p>`;
      else if (turn.text && turn.done && turn.links) {
        const titles = [turn.page?.title, ...(turn.sources || []).map(x => x.title)].filter(Boolean);
        a = md(bracket(turn.text, titles), [...turn.links, ...titles]);
      } else if (turn.text) a = md(turn.text, turn.links);
      else a = '<p class="ask-wait" aria-label="Reading">Reading your notes<span>.</span><span>.</span><span>.</span></p>';
      return `<div class="ask-turn">
        <p class="ask-q">${escH(turn.q)}${turn.about ? `<span class="ask-q-about">about ${escH(turn.about)}</span>` : ''}</p>
        <div class="ask-a${turn.done ? '' : ' writing'}">${a}</div>
        ${turn.done && !turn.error ? sourcesHtml(turn) : ''}
      </div>`;
    }

    function render() {
      intro.hidden = convo.length > 0;
      newBtn.hidden = convo.length === 0;
      thread.innerHTML = convo.map(turnHtml).join('');
    }
    function save() {
      try { sessionStorage.setItem(KEY, JSON.stringify(convo.slice(-12))); } catch {}
    }

    const STARTS_PAGE = ['What does this page connect to?', 'Where do my other notes see this differently?', 'Ask me one question about this.'];
    const STARTS_HOME = ['What have I been circling lately?', 'Where do I write about the body?', 'Give me one question to sit with tonight.'];
    $('.ask-starts', askEl).innerHTML = (pageTitle ? STARTS_PAGE : STARTS_HOME)
      .map(q => `<button type="button">${escH(q)}</button>`).join('');
    $('.ask-starts', askEl).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) { field.value = b.textContent; submit(); }
    });

    function showAbout() {
      about.hidden = !(pageTitle && usePage);
      if (pageTitle) $('i', about).textContent = pageTitle;
    }
    $('button', about).addEventListener('click', () => { usePage = false; showAbout(); field.focus(); });

    function grow() {
      field.style.height = 'auto';
      field.style.height = Math.min(field.scrollHeight, 160) + 'px';
    }
    field.addEventListener('input', grow);
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });

    async function submit() {
      const q = field.value.trim();
      if (!q || busy) return;
      field.value = ''; grow();
      const history = convo.filter(t => t.done && !t.error).slice(-3)
        .flatMap(t => [{ role: 'user', content: t.q }, { role: 'assistant', content: t.text }]);
      const turn = { q, about: usePage ? pageTitle : '', text: '', done: false };
      convo.push(turn);
      render();
      const body = $('.ask-body', askEl);
      body.scrollTop = body.scrollHeight;
      const ctrl = new AbortController();
      busy = ctrl;
      sendBtn.disabled = true;
      const live = () => $('.ask-turn:last-child .ask-a', thread);
      let pending = false;
      const paint = () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          const el = live();
          if (el && turn.text) el.innerHTML = md(turn.text, null);
          const nearEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 140;
          if (nearEnd) body.scrollTop = body.scrollHeight;
        });
      };
      try {
        const res = await fetch('/api/ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: q, page: turn.about, history }),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) throw new Error('http');
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
            if (!line.trim()) continue;
            const ev = JSON.parse(line);
            if (ev.t === 'sources') { turn.page = ev.page; turn.sources = ev.items; document.dispatchEvent(new CustomEvent('rr:ask-pages', { detail: { titles: ev.items.map(i => i.title) } })); }
            else if (ev.t === 'text') { turn.text += ev.s; paint(); }
            else if (ev.t === 'done') { turn.links = ev.links; document.dispatchEvent(new CustomEvent('rr:ask-pages', { detail: { titles: ev.links || [], more: true } })); }
            else if (ev.t === 'error') { turn.error = ev.message; }
          }
        }
        if (!turn.text && !turn.error) turn.error = 'No answer came back. Try asking again.';
      } catch (err) {
        if (ctrl.signal.aborted) turn.error = turn.text ? '' : 'Stopped.';
        else turn.error = 'Reading Room couldn’t reach the librarian. Is the __COMPUTER__ awake?';
        if (turn.text && !turn.error) turn.links = null;
      }
      turn.done = true;
      busy = null;
      sendBtn.disabled = false;
      save();
      render();
    }

    newBtn.addEventListener('click', () => {
      busy?.abort();
      convo = []; save(); render();
      usePage = !!pageTitle; showAbout();
      field.focus();
    });

    let warmed = 0;
    function openAsk() {
      if (Date.now() - warmed > 20 * 60e3) { warmed = Date.now(); fetch('/api/ask/warm', { method: 'POST' }).catch(() => {}); }
      closePeek();
      if (drawer?.classList.contains('on')) { drawer.classList.remove('on'); drawer.setAttribute('aria-hidden', 'true'); }
      render(); showAbout();
      scrim.hidden = false;
      requestAnimationFrame(() => { scrim.classList.add('on'); askEl.classList.add('on'); });
      askEl.setAttribute('aria-hidden', 'false');
      askBtn?.setAttribute('aria-expanded', 'true');
      bar.classList.remove('away');
      const b = $('.ask-body', askEl);
      setTimeout(() => { b.scrollTop = b.scrollHeight; if (matchMedia('(hover: hover)').matches) field.focus({ preventScroll: true }); }, 60);
    }
    closeAsk = () => {
      if (!askEl.classList.contains('on')) return;
      askEl.classList.remove('on');
      scrim.classList.remove('on');
      askEl.setAttribute('aria-hidden', 'true');
      askBtn?.setAttribute('aria-expanded', 'false');
      setTimeout(() => { if (!peek.classList.contains('on') && !drawer?.classList.contains('on')) scrim.hidden = true; }, 300);
      askBtn?.focus({ preventScroll: true });
    };
    askBtn?.addEventListener('click', (e) => { e.stopPropagation(); askEl.classList.contains('on') ? closeAsk() : openAsk(); });
    $$('[data-ask-open]').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); openAsk(); }));
    $('.ask-close', askEl).addEventListener('click', closeAsk);

    let pull = null;
    $('.ask-head', askEl).addEventListener('touchstart', (e) => { pull = e.touches[0].clientY; }, { passive: true });
    $('.ask-head', askEl).addEventListener('touchend', (e) => {
      if (pull !== null && e.changedTouches[0].clientY - pull > 60) closeAsk();
      pull = null;
    });
  }
})();
