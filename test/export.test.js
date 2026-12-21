// The static demo: the sample vault exported to plain files. Every link in
// every exported page must reach a file, titles with odd characters must
// round-trip, and "new on the shelves" must follow the notes' own dates.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE = path.join(REPO, 'sample-vault');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-export-test-'));
process.env.READING_ROOM_VAULT = SAMPLE;
process.env.READING_ROOM_DATA = path.join(scratch, 'data');

const { exportDemo, checkOutDir, keyOf, sitePath, basePath, MARKER, DEFAULT_HOME, DEFAULT_REPO } = await import('../tools/export-demo.mjs');
const { vault, parseNote, build } = await import('../src/vault.js');
const { bindSettings, isPage } = await import('../src/settings.js');

const OUT = path.join(scratch, 'sample');
const ODD = path.join(scratch, 'odd');
const BASED = path.join(scratch, 'based');
const BASE = '/reading-room/demo';
let sample, odd, based, sampleVault;

// Every file under dir, relative, with forward slashes.
function filesIn(dir) {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out.push(path.relative(dir, f).split(path.sep).join('/')); } };
  walk(dir);
  return out;
}
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Does a site-absolute link reach a file, as a static host resolves it?
function resolves(out, href) {
  const u = new URL(href, 'http://demo');
  const parts = decodeURIComponent(u.pathname).split('/').filter(Boolean);
  const file = path.join(out, ...parts);
  if (parts.length && fs.existsSync(file) && fs.statSync(file).isFile()) return true;
  return fs.existsSync(path.join(file, 'index.html'));
}
// A page, book, voice or thread, by its key: the test never makes a path from a raw title.
const pageFile = (out, title, kind = 'p') => path.join(out, kind, keyOf(title), 'index.html');

// Every link and script in every exported page and fragment that fails to resolve.
function brokenLinks(out) {
  const broken = [];
  for (const rel of filesIn(out)) {
    let html;
    if (rel.endsWith('.html')) html = fs.readFileSync(path.join(out, rel), 'utf8');
    else if (rel.startsWith('api/') && rel.endsWith('.json')) html = JSON.parse(fs.readFileSync(path.join(out, rel), 'utf8')).html || '';
    else continue;
    for (const m of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      const href = unesc(m[1]);
      if (href === '/' ? !fs.existsSync(path.join(out, 'index.html')) : !resolves(out, href)) broken.push(`${rel}: ${href}`);
      // Exported links are the export's own: no ?via=, and a named page ends in "/".
      if (/[?&]via=/.test(href) || /^\/(p|book|voice|path)\/[^/?#]+(?:[?#]|$)/.test(href)) broken.push(`${rel}: ${href} (as the app writes it)`);
    }
    for (const m of html.matchAll(/"(\/static\/three\/[^"]+)"/g)) {
      const dir = m[1].endsWith('/') ? m[1] : null;
      if (!fs.existsSync(path.join(out, (dir ? m[1] + 'controls/OrbitControls.js' : m[1]).slice(1)))) broken.push(`${rel}: ${m[1]}`);
    }
  }
  return broken;
}

// Titles with "/", "?", "#", quotes and letters from outside Latin (Review Focus 5).
const SLASHED = 'Why / how? "Quotes" #1 — Zürich';
const HASHED = 'What now? "Maybe" #2 — Åsa';
const LINKED = 'Ünïcode & <angles> — 東京の朝?';
function oddVault() {
  const note = (rel, text, title) => { const n = parseNote(rel, text, { folders: [], files: [] }); if (title) n.title = title; return n; };
  const v = build([
    note('Odd Map.md', `---\ntype: map\n---\n# Odd Map\n\n## Strange names\n- [[${LINKED}]]\n- [[Plain page]]\n`),
    note('odd-1.md', '---\ntype: idea\ndate: 2025-12-01\n---\nA title with a slash in it, made by hand.\n', SLASHED),
    note('odd-2.md', `---\ntype: idea\ndate: 2025-12-02\n---\nLinks to [[${LINKED}]].\n`, HASHED),
    note('odd-3.md', '---\ntype: idea\ndate: 2025-12-03\n---\nNamed in a script from far away.\n', LINKED),
    note('odd-4.md', '---\ntype: idea\ndate: 2025-12-04\n---\nClimbs out of its folder, it hopes.\n', '../evil'),
    note('odd-5.md', '---\ntype: idea\ndate: 2025-12-05\n---\nClimbs further.\n', '../../evil'),
    note('odd-6.md', '---\ntype: idea\ndate: 2025-12-06\n---\nA name Windows keeps for itself.\n', 'con'),
    note('odd-7.md', '---\ntype: idea\ndate: 2025-12-07\n---\nEnds with a dot and a space. \n', 'Trailing. '),
    note('Plain page.md', `---\ntype: idea\ndate: 2025-11-01\n---\nSee [[${LINKED}]].\n`),
  ]);
  return bindSettings(v, { books: [{ note: 'Odd Map', name: 'Odd', colour: '#335577', light: '#99AACC' }], history: { dateField: 'date', log: null } }, []);
}

before(async () => {
  sampleVault = vault();
  sample = await exportDemo(sampleVault, OUT, { name: 'A year of slowing down' });
  odd = await exportDemo(oddVault(), ODD, {});
  based = await exportDemo(vault(), BASED, { name: 'A year of slowing down', base: `${BASE}/`, home: 'https://example.com/rr/', repo: 'https://example.com/code' });
});
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

test('the sample vault exports with no route left out', () => {
  assert.deepEqual(sample.problems, []);
  assert.ok(sample.pages > 150, `${sample.pages} pages`);
  for (const f of ['index.html', 'search/index.html', 'wander/index.html', 'cloud/index.html', 'questions/index.html', 'history/index.html', 'voices/index.html', '404.html',
    'api/cloud.json', 'search-index.json', 'static/app.js', 'static/demo.js', 'static/cloud.js', 'static/style.css', 'static/three/build/three.module.js', 'static/three/build/three.core.js']) {
    assert.ok(fs.existsSync(path.join(OUT, f)), f);
  }
});

test('every link in every exported page and fragment reaches a file', () => {
  assert.deepEqual(brokenLinks(OUT), []);
});

test('the page scripts say "computer" in the vault\'s own word, as the server fills them', () => {
  for (const f of ['static/app.js', 'static/demo.js']) {
    const text = fs.readFileSync(path.join(OUT, f), 'utf8');
    assert.doesNotMatch(text, /__COMPUTER__/, f);
  }
  assert.match(fs.readFileSync(path.join(OUT, 'static/app.js'), 'utf8'), /Is the computer awake\?/);
});

test('every page carries the demo line and demo.js, before app.js', () => {
  const home = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  assert.match(home, /<p class="demo-banner">A demo on an invented vault, ‘A year of slowing down’\. Your own runs on your computer, reading your own notes\. <a href="[^"]+">How to set up yours<\/a> · <a href="[^"]+">The code<\/a><\/p>/);
  assert.ok(home.includes(`<a href="${DEFAULT_HOME}">How to set up yours</a>`));
  assert.ok(home.includes(`<a href="${DEFAULT_REPO}">The code</a>`));
  assert.ok(home.indexOf('/static/demo.js') < home.indexOf('/static/app.js'));
  for (const rel of filesIn(OUT).filter(f => f.endsWith('index.html'))) {
    const html = fs.readFileSync(path.join(OUT, rel), 'utf8');
    if (/http-equiv="refresh"/.test(html)) continue;
    assert.match(html, /class="demo-banner"/, rel);
  }
});

test('"new on the shelves" follows the notes\' date field, at the day after the newest date', () => {
  assert.equal(sample.now.toISOString().slice(0, 10), '2025-12-18');
  const since = sample.now.getTime() - 14 * 864e5;
  const expected = sampleVault.library.filter(n => isPage(sampleVault, n) && Date.parse(n.fm.date_processed) > since).map(n => n.title).sort();
  assert.ok(expected.length > 0 && expected.length < 20, `${expected.length} new pages`);
  const home = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  assert.match(home, new RegExp(`<span class="num">${expected.length}</span>`));
  const fresh = fs.readFileSync(path.join(OUT, 'new/index.html'), 'utf8');
  for (const t of expected) assert.ok(fresh.includes(`>${t.replace(/'/g, '&#39;')}<`), `${t} is on /new`);
  assert.match(home, /Thursday 18 December/);
});

// What a file or folder may be called anywhere: Windows, macOS, Linux, a static host.
const SAFE = /^[A-Za-z0-9_~-]+(\.[A-Za-z0-9]+)*$/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const unsafeNames = (out) => filesIn(out).flatMap(rel => rel.split('/')).filter(seg => seg !== MARKER && (!SAFE.test(seg) || RESERVED.test(seg)));

test('every file and folder in the export has a name safe on every system and host', () => {
  assert.deepEqual([...new Set(unsafeNames(OUT))], []);
  assert.deepEqual([...new Set(unsafeNames(ODD))], []);
  assert.ok(fs.existsSync(path.join(OUT, MARKER)));
});

test('titles with "/", "?", "#", quotes, "..", other scripts or device names round-trip to files and back', () => {
  assert.deepEqual(odd.problems, []);
  assert.deepEqual(brokenLinks(ODD), []);
  for (const t of [SLASHED, HASHED, LINKED, '../evil', '../../evil', 'con', 'Trailing. ']) {
    const file = pageFile(ODD, t);
    assert.ok(fs.existsSync(file), `page for ${t}`);
    const html = fs.readFileSync(file, 'utf8');
    assert.equal(unesc(html.match(/<main class="page"[^>]*data-title="([^"]*)"/)[1]), t);
    const peek = JSON.parse(fs.readFileSync(path.join(ODD, 'api/peek', keyOf(t) + '.json'), 'utf8'));
    assert.equal(peek.title, t);
  }
  // Nothing was written outside the export.
  assert.ok(!fs.existsSync(path.join(scratch, 'evil')) && !fs.existsSync(path.join(ODD, 'evil')));
  // Linked from the book with its via: the link goes straight to that copy.
  const book = fs.readFileSync(pageFile(ODD, 'Odd Map', 'book'), 'utf8');
  const via = book.match(new RegExp(`href="(/p/${keyOf(LINKED)}/via/[^"]+)"`));
  assert.ok(via, 'the book links to the page\'s own copy');
  assert.ok(resolves(ODD, unesc(via[1])));
  // An address as the app writes it maps to the same file (demo.js does this from 404.html).
  const raw = `/p/${encodeURIComponent(LINKED)}?via=${encodeURIComponent('book:Odd Map:0')}`;
  assert.equal(sitePath(raw), unesc(via[1]));
  assert.ok(fs.readFileSync(path.join(ODD, '404.html'), 'utf8').includes('data-missing'));
});

test('titles that differ only in capitals are reported, not written over each other', async () => {
  const note = (rel, text, title) => { const n = parseNote(rel, text, { folders: [], files: [] }); n.title = title; return n; };
  const v = bindSettings(build([
    note('a.md', '---\ntype: idea\ndate: 2025-12-01\n---\nFirst.\n', 'Apple'),
    note('b.md', '---\ntype: idea\ndate: 2025-12-02\n---\nSecond.\n', 'apple'),
  ]), { books: [], history: { dateField: 'date', log: null } }, []);
  const out = path.join(scratch, 'case');
  const r = await exportDemo(v, out, {});
  assert.ok(r.problems.some(p => /apart from capitals/.test(p)), r.problems.join('\n'));
  const kept = fs.readdirSync(path.join(out, 'p')).filter(f => f.toLowerCase() === 'apple');
  assert.equal(kept.length, 1);
  const title = unesc(fs.readFileSync(path.join(out, 'p', kept[0], 'index.html'), 'utf8').match(/data-title="([^"]*)"/)[1]);
  assert.equal(keyOf(title), kept[0]);
});

test('the export refuses a folder it could harm, and empties only its own', async () => {
  // Checked without exporting: these folders are never handed to the exporter here.
  const vaultDir = path.join(scratch, 'a-vault');
  fs.mkdirSync(vaultDir);
  assert.match(checkOutDir(os.homedir(), null), /home folder/);
  assert.match(checkOutDir(path.parse(scratch).root, null), /root of a disk/);
  assert.match(checkOutDir(vaultDir, vaultDir), /in the vault/);
  assert.match(checkOutDir(path.join(vaultDir, 'out'), vaultDir), /in the vault/);
  assert.match(checkOutDir(scratch, vaultDir), /holds the vault/);
  assert.equal(checkOutDir(path.join(scratch, 'brand-new'), vaultDir), null);
  // A folder with someone else's things in it: refused, and left as it was.
  const busy = path.join(scratch, 'busy');
  fs.mkdirSync(busy);
  fs.writeFileSync(path.join(busy, 'keep.txt'), 'mine');
  await assert.rejects(exportDemo(oddVault(), busy, {}), /Not exporting there: .*other things in it/);
  assert.equal(fs.readFileSync(path.join(busy, 'keep.txt'), 'utf8'), 'mine');
  // An earlier export (it holds the marker) is emptied and written again.
  const again = path.join(scratch, 'again');
  await exportDemo(oddVault(), again, {});
  fs.writeFileSync(path.join(again, 'stale.txt'), 'old');
  await exportDemo(oddVault(), again, {});
  assert.ok(!fs.existsSync(path.join(again, 'stale.txt')));
});

test('demo.js computes the same file keys as the exporter', () => {
  const src = fs.readFileSync(path.join(REPO, 'public/demo.js'), 'utf8');
  const body = src.match(/function keyOf\(s\) \{[\s\S]*?\n {2}\}/)[0];
  const clientKey = new Function(`${body}; return keyOf;`)();
  for (const s of ['', 'Plain', SLASHED, HASHED, LINKED, '..', '../evil', 'con', 'COM1', 'a~b.c', 'book:Days:3', '東京'.repeat(40)]) assert.equal(clientKey(s), keyOf(s), s);
  assert.ok(keyOf('東京'.repeat(40)).length <= 180);
});

// Served under a path, like https://example.com/reading-room/demo/: every address
// in pages, fragments, styles, scripts and the manifest starts with it.
test('--base puts every link, fetch, script, font and redirect under the path', () => {
  assert.deepEqual(based.problems, []);
  assert.equal(based.base, BASE);
  const broken = [];
  for (const rel of filesIn(BASED)) {
    let html;
    if (rel.endsWith('.html')) html = fs.readFileSync(path.join(BASED, rel), 'utf8');
    else if (rel.startsWith('api/') && rel.endsWith('.json')) html = JSON.parse(fs.readFileSync(path.join(BASED, rel), 'utf8')).html || '';
    else continue;
    for (const m of html.matchAll(/(?:href|src|action|url)="?=?(\/[^"]*)"/g)) {
      const href = unesc(m[1]);
      if (!href.startsWith(BASE + '/')) { broken.push(`${rel}: ${href} is outside ${BASE}`); continue; }
      const inside = href.slice(BASE.length);
      if (inside !== '/' && inside !== '/search' && !resolves(BASED, inside)) broken.push(`${rel}: ${href}`);
    }
    for (const m of html.matchAll(/"(\/static\/three\/[^"]*)"/g)) broken.push(`${rel}: ${m[1]} is outside ${BASE}`);
  }
  assert.deepEqual(broken, []);
  const cloud = fs.readFileSync(path.join(BASED, 'cloud/index.html'), 'utf8');
  assert.ok(cloud.includes(`"three":"${BASE}/static/three/build/three.module.js"`));
  assert.ok(cloud.includes(`<a href="https://example.com/rr/">How to set up yours</a> · <a href="https://example.com/code">The code</a>`));
  const css = fs.readFileSync(path.join(BASED, 'static/style.css'), 'utf8');
  assert.doesNotMatch(css, /url\(\/static\//);
  for (const m of css.matchAll(/url\((\/[^)]+)\)/g)) assert.ok(resolves(BASED, m[1].slice(BASE.length)), m[1]);
  const manifest = JSON.parse(fs.readFileSync(path.join(BASED, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, `${BASE}/`);
  assert.equal(manifest.icons[0].src, `${BASE}/static/icon.png`);
  for (const n of JSON.parse(fs.readFileSync(path.join(BASED, 'search-index.json'), 'utf8'))) assert.ok(n.h.startsWith(`${BASE}/`) && resolves(BASED, n.h.slice(BASE.length)), n.h);
  assert.match(fs.readFileSync(path.join(BASED, 'static/demo.js'), 'utf8'), new RegExp(`const BASE = '${BASE}';`));
  assert.match(fs.readFileSync(path.join(BASED, 'static/app.js'), 'utf8'), new RegExp(`'${BASE}/p/' \\+ encodeURIComponent`));
  assert.match(fs.readFileSync(path.join(BASED, 'static/cloud.js'), 'utf8'), new RegExp(`'${BASE}/cloud'`));
  assert.match(fs.readFileSync(path.join(OUT, 'static/demo.js'), 'utf8'), /const BASE = '';/);
});

test('--base takes a plain path and refuses anything else', () => {
  assert.equal(basePath(''), '');
  assert.equal(basePath('/'), '');
  assert.equal(basePath('reading-room/demo/'), '/reading-room/demo');
  for (const bad of ['/a b', '/../x', '/a/./b', 'https://x.com/a', "/a'b", '/a"b']) assert.throws(() => basePath(bad), /--base should be a path/, bad);
});
