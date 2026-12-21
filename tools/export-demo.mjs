// The static demo: every route of a Reading Room, rendered to plain files that
// any static host can serve. No server runs there; public/demo.js stands in for
// it in the browser (search, a page at random, reading progress, the librarian's
// notice).
//
//   node tools/export-demo.mjs <vault> <outDir> [--now YYYY-MM-DD] [--name "Vault name"] [--repo URL]
//
// --now   the day the demo is frozen at. Default: the day after the newest date
//         in the vault's history date field, so "new on the shelves" and the
//         history read the same on every export.
// --name  the vault's name, for the demo line at the top of each page.
// --repo  where to set up your own, linked from that line.
//
// Files: every name in a path is keyOf() below, which demo.js repeats: only
// letters, digits, "-", "_" and "~", so it is safe on Windows, macOS, Linux and
// any static host. /p/<title> -> p/<key>/index.html (/book/, /voice/ and /path/
// likewise); a page opened from a book or thread (?via=) -> p/<key>/via/<key>/;
// fragments -> api/peek/<key>.json, api/contents/<key title>/<key via>.json;
// api/cloud.json; search-index.json. Links in the exported pages are rewritten
// to those paths; an address as the app writes it (/p/<title>) reaches 404.html,
// where demo.js sends it on.
//
// The export folder is emptied first, so it must be new, empty, or an earlier
// export (it holds the marker file MARKER), and never the vault, inside it,
// around it, the home folder or a disk's root.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_HOME = 'https://jessesar.com/reading-room/';
export const DEFAULT_REPO = 'https://github.com/jessesar/reading-room';

// The path the demo is served under: '' at a domain's root, or like '/reading-room/demo'.
export function basePath(b) {
  const s = String(b ?? '').trim().replace(/\/+$/, '');
  if (!s) return '';
  const p = s.startsWith('/') ? s : '/' + s;
  if (!/^(\/[A-Za-z0-9._~-]+)+$/.test(p) || /\/\.\.?(\/|$)/.test(p)) throw new Error(`--base should be a path like /reading-room/demo, not "${b}"`);
  return p;
}

// Every absolute address in exported HTML, put under the base.
export const rebase = (html, base) => (base ? html.replace(/\b(href|src|action)="\/(?!\/)/g, `$1="${base}/`).replace(/"\/static\/three\//g, `"${base}/static/three/`) : html);

// The few addresses app.js and cloud.js write themselves; demo.js covers their fetches.
const SCRIPT_PATHS = {
  'app.js': [["'/p/' + encodeURIComponent(title)", (b) => `'${b}/p/' + encodeURIComponent(title)`], ["location.href = '/';", (b) => `location.href = '${b}/';`]],
  'cloud.js': [['`/cloud?at=${', (b) => `\`${b}/cloud?at=\${`], ["history.pushState({}, '', '/cloud');", (b) => `history.pushState({}, '', '${b}/cloud');`]],
};
function rebaseScript(name, text, base) {
  for (const [from, to] of SCRIPT_PATHS[name] || []) {
    if (!text.includes(from)) throw new Error(`public/${name} no longer has ${from}; update SCRIPT_PATHS in tools/export-demo.mjs`);
    text = text.replaceAll(from, () => to(base));
  }
  return text;
}

export const MARKER = '.reading-room-demo';

// A file-name-safe key for any string. Kept in step with keyOf() in public/demo.js.
// A name Windows keeps for devices (con, nul, com1…) gets a "~" on the end,
// which no other key has.
export function keyOf(s) {
  let k = encodeURIComponent(String(s)).replace(/[!'()*~.]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%/g, '~');
  if (k.length > 180) {
    let h = 2166136261;
    for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); }
    k = k.slice(0, 160) + '-' + (h >>> 0).toString(16);
  }
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(k) ? k + '~' : k;
}

const NAMED = /^\/(p|book|voice|path)\/([^/]+)$/;

// Where a link as the app writes it lives in the export: /p/<title>?via=…
// -> /p/<key>/via/<key>/, /book/<title> -> /book/<key>/. Others are unchanged.
export function sitePath(href) {
  const u = new URL(href, 'http://local');
  const m = u.pathname.match(NAMED);
  if (!m) return href;
  let to = `/${m[1]}/${keyOf(decodeURIComponent(m[2]))}/`;
  const via = u.searchParams.get('via');
  if (m[1] === 'p' && via) { to += `via/${keyOf(via)}/`; u.searchParams.delete('via'); }
  return to + u.search + u.hash;
}

const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
// Every site link in a piece of HTML, pointed at its place in the export.
const relink = (html) => html.replace(/href="(\/[^"]*)"/g, (all, h) => {
  const to = sitePath(unesc(h));
  return to === unesc(h) ? all : `href="${escAttr(to)}"`;
});

// Is it safe to empty `out` and write the demo there?
export function checkOutDir(out, vaultDir) {
  // The real path, through any links, of the folder or of where it would be made.
  const real = (x) => {
    const p = path.resolve(x);
    try { return fs.realpathSync(p); } catch {}
    const up = path.dirname(p);
    return up === p ? p : path.join(real(up), path.basename(p));
  };
  const o = real(out);
  const inside = (child, parent) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
  if (path.parse(o).root === o) return `${o} is the root of a disk`;
  if (o === real(os.homedir())) return `${o} is your home folder`;
  if (vaultDir) {
    const v = real(vaultDir);
    if (inside(o, v)) return `${o} is in the vault; the export never writes there`;
    if (inside(v, o)) return `${o} holds the vault`;
  }
  if (fs.existsSync(o)) {
    if (!fs.statSync(o).isDirectory()) return `${o} is a file`;
    const entries = fs.readdirSync(o);
    if (entries.length && !entries.includes(MARKER)) return `${o} has other things in it; choose a new or empty folder (an earlier export is fine)`;
  }
  return null;
}

const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// The app's modules, imported once the environment (vault, data folder) is set.
async function app() {
  const imp = (f) => import(pathToFileURL(path.join(REPO, f)).href);
  const [pages, settings, library, cloud, render, crawl] = await Promise.all([
    imp('src/pages.js'), imp('src/settings.js'), imp('src/library.js'), imp('src/cloud.js'), imp('src/render.js'), imp('tools/snapshot/crawl.mjs'),
  ]);
  return { ...pages, ...settings, ...library, ...cloud, ...render, crawl: crawl.crawl, hrefs: crawl.hrefs };
}

// "Now" for the demo: the given day, or the day after the newest date in the
// history date field. Noon, so no time zone moves it to another day.
export function demoNow(v, historyOf, day) {
  if (day) {
    const m = String(day).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new Error(`--now should be a day like 2025-12-15, not "${day}"`);
    return new Date(+m[1], +m[2] - 1, +m[3], 12).getTime();
  }
  const field = historyOf(v).dateField;
  let newest = -Infinity;
  for (const n of field ? v.library : []) {
    const at = n.fm[field] ? Date.parse(String(n.fm[field])) : NaN;
    if (Number.isFinite(at) && at > newest) newest = at;
  }
  if (!Number.isFinite(newest)) return Date.now();
  const d = new Date(newest);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 12).getTime();
}

// File times mean nothing in a fresh checkout. When the vault names a date
// field, every note's times come from it, so "new on the shelves" and the
// history follow the notes' own dates. A note without one counts as old.
function timesFromDates(v, historyOf) {
  const field = historyOf(v).dateField;
  if (!field) return;
  const dated = v.notes.map(n => (n.fm[field] ? Date.parse(String(n.fm[field])) : NaN));
  const oldest = Math.min(...dated.filter(Number.isFinite));
  v.notes.forEach((n, i) => {
    const at = Number.isFinite(dated[i]) ? dated[i] : Number.isFinite(oldest) ? oldest : 0;
    n.mtime = at;
    n.birthtime = at;
  });
}

// One route, as the server answers it (src/server.js), for a visitor with no
// reading state.
function renderRoute(A, v, route) {
  const state = { opened: {}, read: {}, last: null, today: null };
  const url = new URL(route, 'http://local');
  const p = decodeURIComponent(url.pathname);
  const html = (body, status = 200) => ({ status, body, type: 'html' });
  const json = (data, status = 200) => ({ status, body: JSON.stringify(data), type: 'json' });
  const missing = (what) => html(A.notFoundPage(what, v), 404);
  // By exact title first: the app's own lookup reads a "/" as a folder.
  const find = (t) => v.library.find(n => n.title === t) || v.backroom.find(n => n.title === t) || v.resolve(t);

  if (p === '/') return html(A.homePage(v, state, A.todaysPage(v, state).note));
  if (p === '/manifest.webmanifest') {
    return { status: 200, type: 'file', body: JSON.stringify({
      name: 'Reading Room', short_name: 'Reading Room', start_url: '/', display: 'standalone',
      background_color: '#E8EBE4', theme_color: '#E8EBE4',
      icons: [{ src: '/static/icon.png', sizes: '512x512', type: 'image/png' }],
    }) };
  }
  if (p.startsWith('/book/')) { const h = A.bookPage(v, state, p.slice(6)); return h ? html(h) : missing(p.slice(6)); }
  if (p.startsWith('/p/')) {
    const note = find(p.slice(3));
    if (!note) return missing(p.slice(3));
    if (A.isBook(v, note.title) && A.bookPage(v, state, note.title)) return { status: 302, location: `/book/${encodeURIComponent(note.title)}`, type: 'redirect', body: '' };
    return html(A.notePage(v, state, note, url.searchParams.get('via') || '', false));
  }
  if (p.startsWith('/path/')) { const rp = A.pathOf(v, p.slice(6)); return rp ? html(A.pathPage(v, state, rp)) : missing(p.slice(6)); }
  if (p.startsWith('/voice/')) { const h = A.voiceRoomPage(v, p.slice(7)); return h ? html(h) : missing(p.slice(7)); }
  if (p === '/voices') return html(A.voicesPage(v));
  if (p === '/new') return html(A.newPage(v, state));
  if (p === '/questions') return html(A.questionsPage(v));
  if (p === '/history') return html(A.historyPage(v));
  if (p === '/cloud') return html(A.cloudPage(v));
  if (p === '/search') return html(A.searchPage(v, url.searchParams.get('q')));
  if (p === '/backroom') return html(A.backroomPage(v));
  if (p === '/api/cloud') { const g = A.cloudGraph(v); return json({ ...g, nodes: g.nodes.map(n => ({ ...n, r: 0 })) }); }
  if (p === '/api/peek') {
    const note = find(url.searchParams.get('t') || '');
    return note ? json({ title: note.title, html: A.peekFragment(v, note) }) : json({ error: 'No such page' }, 404);
  }
  if (p === '/api/contents') return json({ html: A.contentsFragment(v, state, url.searchParams.get('t') || '', url.searchParams.get('via') || '') });
  return missing(p);
}

// Where a route's answer goes in the export, or null for routes the browser
// answers itself (a search with a query).
function fileOf(route) {
  const url = new URL(route, 'http://local');
  const p = decodeURIComponent(url.pathname);
  const q = url.searchParams;
  if (p === '/api/cloud') return 'api/cloud.json';
  if (p === '/api/peek') return `api/peek/${keyOf(q.get('t') || '')}.json`;
  if (p === '/api/contents') return `api/contents/${keyOf(q.get('t') || '') || '~'}/${keyOf(q.get('via') || '') || '~'}.json`;
  if (p === '/manifest.webmanifest') return 'manifest.webmanifest';
  if (p === '/search') return q.get('q') ? null : 'search/index.html';
  const base = sitePath(route).replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '');
  return base ? `${base}/index.html` : 'index.html';
}

// three.js files the cloud imports, followed through their own imports.
function threeFiles() {
  const roots = { 'three/build/': path.join(REPO, 'node_modules/three/build'), 'three/addons/': path.join(REPO, 'node_modules/three/examples/jsm') };
  const toUrl = (spec) => (spec === 'three' ? 'three/build/three.module.js' : spec.startsWith('three/addons/') ? spec : null);
  const fileFor = (u) => { for (const [pre, dir] of Object.entries(roots)) if (u.startsWith(pre)) return path.join(dir, u.slice(pre.length)); return null; };
  const seen = new Map(); // url (under /static/) -> file
  const visit = (text, fromUrl) => {
    for (const m of text.matchAll(/(?:^|[\s;])(?:import|export)\s*(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      const u = spec.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(fromUrl), spec)) : toUrl(spec);
      if (!u || seen.has(u)) continue;
      const file = fileFor(u);
      if (!file || !fs.existsSync(file)) throw new Error(`three.js file not found for ${spec}`);
      seen.set(u, file);
      visit(fs.readFileSync(file, 'utf8'), u);
    }
  };
  visit(fs.readFileSync(path.join(REPO, 'public/cloud.js'), 'utf8'), 'cloud.js');
  return seen;
}

// Writes one file. Names that differ only in case would be one file on macOS
// and Windows: the first stays, the clash is reported.
function writer(out, problems) {
  const taken = new Map(); // lower-cased path -> path
  return (rel, body) => {
    const file = path.resolve(out, rel);
    if (!file.startsWith(out + path.sep)) throw new Error(`refusing to write outside the export: ${rel}`);
    const low = rel.toLowerCase();
    if (taken.has(low) && taken.get(low) !== rel) { problems.push(`${rel}: same name as ${taken.get(low)} apart from capitals; left out`); return; }
    taken.set(low, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
}

const redirectPage = (to) => `<!doctype html>
<meta charset="utf-8">
<title>Reading Room</title>
<meta http-equiv="refresh" content="0; url=${to.replace(/"/g, '&quot;')}">
<link rel="canonical" href="${to.replace(/"/g, '&quot;')}">
<p><a href="${to.replace(/"/g, '&quot;')}">Go on</a></p>
`;

// Renders vault `v` into `outDir` (emptied first). Returns a summary.
export async function exportDemo(v, outDir, { now: day, name = '', home = DEFAULT_HOME, repo = DEFAULT_REPO, base: rawBase = '', vaultDir = v.vaultDir } = {}) {
  const base = basePath(rawBase);
  const A = await app();
  const out = path.resolve(outDir);
  const refused = checkOutDir(out, vaultDir);
  if (refused) throw new Error(`Not exporting there: ${refused}.`);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, MARKER), 'A Reading Room demo export. The next export empties this folder.\n');

  timesFromDates(v, A.historyOf);
  const now = demoNow(v, A.historyOf, day);
  v.demo = { name, home, repo };

  // The clock stands still at "now" while the pages render.
  const RealDate = globalThis.Date;
  class DemoDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(now); else super(...args); }
    static now() { return now; }
  }
  globalThis.Date = DemoDate;
  const answers = new Map(); // route -> answer
  try {
    const get = (_base, route) => {
      if (!answers.has(route)) answers.set(route, renderRoute(A, v, route));
      const r = answers.get(route);
      return `${r.status}${r.location ? ` -> ${r.location}` : ''}\n${r.body}`;
    };
    await A.crawl('', get);

    // Every page without its ?via= too (a link from a peek or a search has none).
    for (const route of [...answers.keys()]) {
      const u = new URL(route, 'http://local');
      if (u.pathname.startsWith('/p/')) get('', u.pathname);
    }
    // The contents drawer asks with the page's own title and via (app.js openDrawer).
    for (const r of [...answers.values()]) {
      if (r.type !== 'html' || r.status !== 200) continue;
      const page = r.body.match(/<main class="page"[^>]*\sdata-title="([^"]*)" data-via="([^"]*)"/);
      const book = r.body.match(/<main class="book"[^>]*\sdata-book="([^"]*)"/);
      const [t, via] = page ? [unesc(page[1]), unesc(page[2])] : book ? ['', `book:${unesc(book[1])}:-1`] : ['', ''];
      get('', `/api/contents?t=${encodeURIComponent(t)}&via=${encodeURIComponent(via)}`);
    }
    // A peek for every note, by its title.
    for (const n of v.notes) get('', `/api/peek?t=${encodeURIComponent(n.title)}`);
    // Pages linked only from fragments (the drawer, a peek): render those too.
    for (let grew = true; grew;) {
      grew = false;
      for (const r of [...answers.values()]) {
        if (r.type !== 'json' || r.status !== 200) continue;
        const html = JSON.parse(r.body).html;
        if (!html) continue;
        for (const h of A.hrefs(html)) if (!answers.has(h)) { get('', h); grew = true; }
      }
    }
  } finally {
    globalThis.Date = RealDate;
  }

  // Pages and fragments, their links pointed at the exported files.
  const problems = [];
  const write = writer(out, problems);
  let pages = 0;
  for (const [route, r] of answers) {
    const rel = fileOf(route);
    if (!rel) continue;
    if (r.status === 302) { write(rel, redirectPage(base + sitePath(r.location))); continue; }
    if (r.status !== 200) { problems.push(`${route}: ${r.status}`); if (r.type !== 'html') continue; }
    let body = r.body;
    if (r.type === 'html') { body = rebase(relink(body), base); pages++; }
    else if (r.type === 'json' && rel.startsWith('api/')) {
      const data = JSON.parse(body);
      if (typeof data.html === 'string') data.html = rebase(relink(data.html), base);
      body = JSON.stringify(data);
    } else if (rel === 'manifest.webmanifest') {
      const data = JSON.parse(body);
      data.start_url = base + data.start_url;
      for (const icon of data.icons) icon.src = base + icon.src;
      body = JSON.stringify(data);
    }
    write(rel, body);
  }

  // The search index: what search and "a page at random" need in the browser.
  const index = v.library.map(n => ({ t: n.title, h: base + sitePath(A.hrefFor(n, undefined, v)), k: A.voiceOf(v, n).key, s: n.subtitle || '', x: n.text, p: A.isPage(v, n) ? 1 : 0 }));
  write('search-index.json', JSON.stringify(index));
  // "Open a page at random": demo.js picks one when it lands here.
  write('wander/index.html', rebase(A.layout({ v, title: 'Reading Room', body: '<main class="room"><p class="lede">Finding a page at random…</p></main>', bodyClass: 'is-room' }), base));
  // Also where an address as the app writes it lands: demo.js sends it on.
  write('404.html', rebase(A.layout({ v, title: 'Not found · Reading Room', body: '<main class="gate" data-missing><h1>No such page</h1><p class="lede">There is no page here. Go back to <a href="/">the lectern</a>.</p></main>', bodyClass: 'is-gate' }), base));

  // Static files, as the server sends them.
  const computer = A.wordsOf(v).computer;
  const css = fs.readFileSync(path.join(REPO, 'public/style.css'), 'utf8');
  write('static/style.css', css.replaceAll('url(/static/', `url(${base}/static/`));
  write('static/icon.png', fs.readFileSync(path.join(REPO, 'public/icon.png')));
  write('static/cloud.js', rebaseScript('cloud.js', fs.readFileSync(path.join(REPO, 'public/cloud.js'), 'utf8'), base));
  write('static/app.js', A.fillScript(rebaseScript('app.js', fs.readFileSync(path.join(REPO, 'public/app.js'), 'utf8'), base), computer));
  write('static/demo.js', A.fillScript(fs.readFileSync(path.join(REPO, 'public/demo.js'), 'utf8'), computer).replaceAll('__BASE__', base));
  write('favicon.ico', fs.readFileSync(path.join(REPO, 'public/icon.png')));
  for (const m of new Set(css.match(/\/static\/fonts\/literata-[\w-]+\.woff2/g))) {
    write(m.slice(1), fs.readFileSync(path.join(REPO, 'node_modules/@fontsource-variable/literata/files', path.basename(m))));
  }
  for (const [u, file] of threeFiles()) write(`static/${u}`, fs.readFileSync(file));

  return { pages, routes: answers.size, now: new Date(now), problems, out, base };
}

// ---------- the command ----------

async function main(argv) {
  const args = [], opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['--now', '--name', '--home', '--repo', '--base'].includes(a)) opts[a.slice(2)] = argv[++i];
    else args.push(a);
  }
  if (args.length !== 2) {
    console.error('usage: node tools/export-demo.mjs <vault> <outDir> [--now YYYY-MM-DD] [--name "Vault name"] [--base /path] [--home URL] [--repo URL]');
    process.exit(2);
  }
  const [vaultDir, outDir] = args.map(a => path.resolve(a));
  try { basePath(opts.base); } catch (err) { console.error(`\n  ${err.message}\n`); process.exit(2); }
  if (!fs.existsSync(vaultDir)) { console.error(`No vault at ${vaultDir}`); process.exit(1); }
  const refused = checkOutDir(outDir, vaultDir);
  if (refused) { console.error(`\n  Not exporting there: ${refused}.\n`); process.exit(1); }
  process.env.READING_ROOM_VAULT = vaultDir;
  process.env.READING_ROOM_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-export-'));
  try {
    const { vault } = await import(pathToFileURL(path.join(REPO, 'src/vault.js')).href);
    const r = await exportDemo(vault(), outDir, { ...opts, vaultDir });
    console.log(`\n  Exported ${r.pages} pages (${r.routes} routes) to ${r.out}`);
    console.log(`  Frozen at ${r.now.toDateString()}.`);
    if (r.base) console.log(`  Serve it under ${r.base}/ (every link, script and font points there).`);
    if (r.problems.length) { console.log('\n  Some routes did not render:'); for (const p of r.problems) console.log(`    ${p}`); }
    console.log('');
    process.exitCode = r.problems.length ? 1 : 0;
  } finally {
    fs.rmSync(process.env.READING_ROOM_DATA, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
