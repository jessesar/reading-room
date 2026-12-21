// Reading Room, the static demo: stands in for the server in the browser.
// Loaded before app.js (and the cloud) only on pages from tools/export-demo.mjs.
// Answers the app's /api calls from exported files, keeps reading progress in
// this browser only, searches and picks a page at random here, and says the
// librarian isn't in.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  // The path the export is served under ('' at a domain's root), filled in by the exporter.
  const BASE = '__BASE__';
  const local = (p) => (BASE && (p === BASE || p.startsWith(BASE + '/')) ? p.slice(BASE.length) || '/' : p);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Kept in step with keyOf() in tools/export-demo.mjs.
  function keyOf(s) {
    let k = encodeURIComponent(String(s)).replace(/[!'()*~.]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%/g, '~');
    if (k.length > 180) {
      let h = 2166136261;
      for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); }
      k = k.slice(0, 160) + '-' + (h >>> 0).toString(16);
    }
    return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(k) ? k + '~' : k;
  }
  // Where an address as the app writes it lives in the export (sitePath() there).
  function sitePath(href) {
    const u = new URL(href, location.href);
    const m = local(u.pathname).match(/^\/(p|book|voice|path)\/([^/]+)$/);
    if (!m) return null;
    let to = `${BASE}/${m[1]}/${keyOf(decodeURIComponent(m[2]))}/`;
    const via = u.searchParams.get('via');
    if (m[1] === 'p' && via) { to += `via/${keyOf(via)}/`; u.searchParams.delete('via'); }
    return to + u.search + u.hash;
  }

  // ---------- reading state, in this browser only ----------

  const STORE = 'rr-demo-state';
  function readState() {
    try { return { opened: {}, read: {}, last: null, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; }
    catch { return { opened: {}, read: {}, last: null }; }
  }
  function updateState(fn) {
    const s = readState();
    fn(s);
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch {}
    return s;
  }
  // What the server does with POST /api/progress.
  function progress(msg) {
    const title = String(msg.title || '');
    if (!title) return;
    const scroll = Math.min(1, Math.max(0, Number(msg.scroll) || 0));
    updateState(s => {
      if (msg.done) s.read[title] = s.read[title] || Date.now();
      if (!s.last || s.last.title === title) {
        s.last = { title, via: String(msg.via || ''), scroll, done: !!msg.done || !!s.read[title] && scroll > 0.9, at: Date.now() };
      }
    });
  }

  // Pages you finished are marked, as the server marks them. Exported links
  // name a page by its key: /p/<key>/…
  function markRead(root) {
    const read = new Set(Object.keys(readState().read).map(keyOf));
    for (const a of $$(`li > a[href^="${BASE}/p/"]`, root)) {
      const k = local(a.getAttribute('href')).match(/^\/p\/([^/?#]+)/)?.[1];
      if (k && read.has(k)) a.parentElement.classList.add('is-read');
    }
  }

  // ---------- the server's answers, from files ----------

  const NOTICE = 'The librarian isn’t in the demo. In your own Reading Room it is a small model that runs on your __COMPUTER__ with Ollama: it reads your notes, answers from them, and points to the pages it read. Nothing you ask leaves your __COMPUTER__.';
  const realFetch = window.fetch.bind(window);
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const p = local(url.pathname), q = url.searchParams;
    if (url.origin !== location.origin || !p.startsWith('/api/')) return realFetch(input, init);
    // Before any await: on pagehide this must land now.
    if (p === '/api/progress') {
      try { progress(JSON.parse(init.body)); } catch {}
      return new Response(null, { status: 204 });
    }
    if (p === '/api/peek') return realFetch(`${BASE}/api/peek/${keyOf(q.get('t') || '')}.json`);
    if (p === '/api/contents') {
      const res = await realFetch(`${BASE}/api/contents/${keyOf(q.get('t') || '') || '~'}/${keyOf(q.get('via') || '') || '~'}.json`);
      if (!res.ok) return res;
      const data = await res.json();
      const box = document.createElement('div');
      box.innerHTML = data.html;
      markRead(box);
      return json({ html: box.innerHTML });
    }
    if (p === '/api/cloud') {
      const res = await realFetch(`${BASE}/api/cloud.json`);
      if (!res.ok) return res;
      const data = await res.json();
      const read = readState().read;
      for (const n of data.nodes) n.r = read[n.t] ? 1 : 0;
      return json(data);
    }
    if (p === '/api/ask/warm') return json({ ok: false });
    if (p === '/api/ask/status') return json({ running: false, chat: null, embed: null });
    if (p === '/api/ask') {
      return new Response(JSON.stringify({ t: 'error', kind: 'demo', message: NOTICE }) + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
    }
    return json({ error: 'Not in the demo' }, 404);
  };
  // Progress goes through fetch above, which keeps it here and at once.
  try { Object.defineProperty(navigator, 'sendBeacon', { value: undefined, configurable: true }); } catch {}

  // ---------- addresses as the app writes them ----------

  // The export names pages by key and rewrote its own links; a link made in
  // the browser (/p/<title>, no slash at the end) is pointed there too.
  const RAW = 'a[href^="/p/"], a[href^="/book/"], a[href^="/voice/"], a[href^="/path/"]';
  function rewrite(root) {
    const links = root.matches?.(RAW) ? [root] : [];
    for (const a of [...links, ...$$(RAW, root)]) {
      const h = a.getAttribute('href');
      if (/^[^?#]*\/(?:[?#]|$)/.test(h)) continue; // already the export's own
      const to = sitePath(h);
      if (to) a.setAttribute('href', to);
    }
  }

  // ---------- search and a page at random ----------

  let index = null;
  const loadIndex = () => (index ||= realFetch(`${BASE}/search-index.json`).then(r => r.json()));

  async function randomPage() {
    const pool = (await loadIndex()).filter(n => n.p);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return pick ? pick.h : `${BASE}/`;
  }

  // The same results the server's search page shows.
  function results(all, query) {
    const needle = query.toLowerCase();
    const inTitle = all.filter(n => n.t.toLowerCase().includes(needle));
    const titles = new Set(inTitle.map(n => n.t));
    const inText = all.filter(n => !titles.has(n.t) && n.x.includes(needle));
    const row = (n, snippet) => `<li style="--cloth: var(--v-${n.k})"><a href="${esc(n.h)}"><span class="pt">${esc(n.t)}</span><span class="sub">${snippet || esc(n.s)}</span></a></li>`;
    const snip = (n) => {
      const i = n.x.indexOf(needle);
      const from = Math.max(0, i - 70);
      const raw = n.x.slice(from, i + needle.length + 90);
      const at = raw.indexOf(needle);
      return (from > 0 ? '…' : '') + esc(raw.slice(0, at)) + `<mark>${esc(raw.slice(at, at + needle.length))}</mark>` + esc(raw.slice(at + needle.length)) + '…';
    };
    return (inTitle.length || inText.length)
      ? `${inTitle.length ? `<h2 class="quiet">Titles</h2><ul class="pages">${inTitle.map(n => row(n)).join('')}</ul>` : ''}
         ${inText.length ? `<h2 class="quiet">In the text</h2><ul class="pages">${inText.slice(0, 60).map(n => row(n, snip(n))).join('')}</ul>` : ''}`
      : `<p class="lede">No page mentions “${esc(query)}”. Try a shorter word, or a name.</p>`;
  }

  // ---------- on each page ----------

  const params = new URLSearchParams(location.search);
  const page = $('main.page');

  // An address as the app writes it (/p/<title>?via=…) isn't a file here, so
  // it lands on 404.html: send it on to the export's copy, once. The export's
  // own addresses end in "/"; one of those that is missing stays missing.
  const GUARD = 'rr-demo-404';
  if ($('main[data-missing]')) {
    const to = location.pathname.endsWith('/') ? null : sitePath(location.pathname + location.search + location.hash);
    let tried = null;
    try { tried = sessionStorage.getItem(GUARD); sessionStorage.setItem(GUARD, to || ''); } catch {}
    if (to && to !== tried) { location.replace(to); return; }
  } else {
    try { sessionStorage.removeItem(GUARD); } catch {}
  }
  // A page whose title is already a safe name (/p/Seneca) is a file, so a typed
  // ?via= reaches its plain copy: send it on to the copy for that book or thread.
  if (page && params.has('via') && params.get('via') !== page.dataset.via && !/\/via\//.test(location.pathname)) {
    const to = sitePath(location.pathname.replace(/\/$/, '') + location.search + location.hash);
    if (to) { location.replace(to); return; }
  }

  // Opening a page, as the server records it.
  if (page && page.dataset.track === '1') {
    const title = page.dataset.title;
    const resume = params.has('resume');
    const s = updateState(st => {
      st.opened[title] = Date.now();
      if (!resume || st.last?.title !== title) st.last = { title, via: page.dataset.via || '', scroll: 0, done: false, at: Date.now() };
    });
    if (resume && s.last?.title === title) page.dataset.resume = String(Number(s.last.scroll) || 0);
  }

  // The lectern: where you were reading.
  const lectern = $('main.lectern');
  const last = readState().last;
  if (lectern && last && !last.done && !$('.continue', lectern)) {
    const f = last.scroll || 0;
    const where = f < 0.08 ? 'you had just begun' : f < 0.4 ? 'about a third of the way in' : f < 0.65 ? 'about halfway' : 'nearly at the end';
    const href = sitePath(`/p/${encodeURIComponent(last.title)}${last.via ? `?via=${encodeURIComponent(last.via)}&resume=1` : '?resume=1'}`);
    const sec = document.createElement('section');
    sec.className = 'continue';
    sec.innerHTML = `<p>You were reading <a class="go" href="${esc(href)}">${esc(last.title)}</a>, ${where}.</p>`;
    ($('.today', lectern) || $('.date', lectern))?.after(sec);
  }

  markRead(document);
  rewrite(document);
  // Links made later in the browser (the librarian's, say) too.
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) rewrite(n);
  }).observe(document.body, { childList: true, subtree: true });

  // Open a page at random.
  if (/^\/wander\/?$/.test(local(location.pathname))) randomPage().then(h => location.replace(h));
  document.addEventListener('click', (e) => {
    const a = e.target.closest(`a[href="${BASE}/wander"]`);
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    randomPage().then(h => { location.href = h; });
  });

  // Search: the page comes without results; they are found here.
  const search = $('main.search');
  const query = (params.get('q') || '').trim();
  if (search && query) {
    const input = $('input[name="q"]', search);
    input.value = query;
    input.removeAttribute('autofocus');
    loadIndex().then(all => { $('form', search).insertAdjacentHTML('afterend', results(all, query)); });
  }

  // The librarian: once app.js has set the panel up, say it isn't here.
  document.addEventListener('DOMContentLoaded', () => {
    const intro = $('.ask-intro');
    if (!intro) return;
    intro.innerHTML = `<p>${esc(NOTICE)}</p>`;
    const form = $('.ask-form');
    if (form) form.style.display = 'none';
  });
})();
