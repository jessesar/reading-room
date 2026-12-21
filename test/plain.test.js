// A vault with no settings file, or only part of one, still looks complete:
// sections with nothing to show are hidden, not shown empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
process.env.READING_ROOM_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-plain-'));

const { parseNote, build } = await import('../src/vault.js');
const { bindSettings, loadSettings, booksOf, bookTitles, DEFAULT_CLOTHS } = await import('../src/settings.js');
const { books, bookOf, shelvesOf, contextOf, history } = await import('../src/library.js');
const { cloudGraph } = await import('../src/cloud.js');
const pages = await import('../src/pages.js');
const { crawl } = await import('../tools/snapshot/crawl.mjs');

const STATE = { opened: {}, read: {}, last: null, today: null };
const T0 = Date.parse('2026-06-01T12:00:00Z');

// Notes as the vault reads them, with file times set by hand.
const note = (rel, text, day = 0) => Object.assign(parseNote(rel, text, { folders: [], files: [] }), { mtime: T0 + day * 864e5, birthtime: T0 + day * 864e5 });
const bind = (notes, settings = loadSettings(path.join(REPO, 'test/fixtures/empty')).settings) => bindSettings(build(notes), settings, []);

// ---------- a running Reading Room on a copy of a fixture ----------

async function serve(fixture, port, extra = {}) {
  const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-plain-vault-'));
  fs.cpSync(path.join(HERE, 'fixtures', fixture), vaultDir, { recursive: true });
  for (const [rel, text] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(vaultDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(vaultDir, rel), text);
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-plain-data-'));
  const child = spawn(process.execPath, [path.join(REPO, 'src/server.js')], {
    env: { ...process.env, READING_ROOM_VAULT: vaultDir, READING_ROOM_DATA: dataDir, PORT: String(port), HOST: '127.0.0.1', NO_QR: '1', OLLAMA_HOST: 'http://127.0.0.1:9' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  const stop = () => { child.removeAllListeners('exit'); child.kill(); fs.rmSync(vaultDir, { recursive: true, force: true }); fs.rmSync(dataDir, { recursive: true, force: true }); };
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('server did not start:\n' + out)), 20000);
      child.stdout.on('data', (b) => { out += b; if (/Reading Room is open/.test(out)) { clearTimeout(t); resolve(); } });
      child.stderr.on('data', (b) => { out += b; });
      child.on('error', (e) => { clearTimeout(t); reject(e); });
      child.on('exit', (c) => { clearTimeout(t); reject(new Error(`server exited ${c}:\n${out}`)); });
    });
  } catch (err) { stop(); throw err; }
  return { base: `http://127.0.0.1:${port}`, stop, output: () => out };
}

// Every route the crawler finds, plus each room and the drawer on its own.
async function everyRoute(base) {
  const routes = await crawl(base);
  for (const r of ['/voices', '/questions', '/history', '/new', '/cloud', '/search', '/api/contents', '/api/cloud']) {
    if (!routes.has(r)) {
      const res = await fetch(base + r, { redirect: 'manual' });
      routes.set(r, `${res.status}\n${await res.text()}`);
    }
  }
  return routes;
}

function assertComplete(routes, { threads }) {
  for (const [route, text] of routes) {
    const status = text.slice(0, text.indexOf('\n'));
    const body = text.slice(text.indexOf('\n') + 1);
    assert.equal(status, '200', `${route} answers`);
    assert.doesNotMatch(body, /The zero books|The 0 books/, `${route} counts no zero books`);
    assert.doesNotMatch(body, /<section[^>]*>\s*<\/section>/, `${route} has no empty section`);
    assert.doesNotMatch(body, /<h2[^>]*>\s*(<[^>]+>)*\s*<\/h2>/, `${route} has no empty heading`);
    assert.doesNotMatch(body, /<div class=\\?"(tree|shelf)\\?"><\/div>/, `${route} has no empty shelf or tree`);
    // (The cloud's own lists fill in the browser; /new opens a list just before its first day's heading.)
    assert.doesNotMatch(body, /<ul(?! class=\\?"cloud-)[^>]*><\/ul>(?!<h2)/, `${route} has no empty list`);
    if (!threads) {
      assert.doesNotMatch(body, /<h2[^>]*>Threads<\/h2>/, `${route} has no Threads heading`);
      assert.doesNotMatch(body, /data-pop-open=\\?"threads/, `${route} offers no threads to travel`);
    }
  }
}

test('a bare vault (two folders, no settings) answers every route, with nothing shown empty', async () => {
  const srv = await serve('bare', 4798);
  try {
    const routes = await everyRoute(srv.base);
    assertComplete(routes, { threads: false });
    assert.ok(routes.size > 20, `crawled ${routes.size} routes`);
    const home = routes.get('/');
    assert.equal((home.match(/class="spine"/g) || []).length, 2);
    assert.match(home, /The two books/);
    assert.match(home, /href="\/book\/Garden"/);
    assert.match(home, /href="\/book\/Workshop"/);
    assert.match(home, /1 chapter<br>3 pages/, 'one chapter, not "1 chapters"');
    assert.doesNotMatch(home, /shelf-snug/, 'two short names keep the full spines');
    assert.doesNotMatch(home, /href="\/voices"|href="\/questions"/, 'no voices or questions to point to');
    const garden = routes.get('/book/Garden');
    assert.match(garden, /<h1>Garden<\/h1>/);
    assert.deepEqual([...garden.matchAll(/class="chapter-title">([^<]+)</g)].map(m => m[1]), ['Pages', 'Seasons']);
    const cloud = JSON.parse(routes.get('/api/cloud').split('\n').slice(1).join('\n'));
    assert.deepEqual(cloud.books.map(b => [b.title, b.name]), [['Garden', 'Garden'], ['Workshop', 'Workshop']]);
    assert.equal(cloud.nodes.find(n => n.t === 'Compost').b, 0);
    assert.equal(cloud.nodes.find(n => n.t === 'Planing').b, 1);
    assert.equal(cloud.nodes.find(n => n.t === 'Start here').b, -1);
    assert.ok(cloud.nodes.every(n => Number.isFinite(n.a) && n.p.every(Number.isFinite)));
    assert.match(routes.get('/voices'), /No voices are named in your notes yet/);
    assert.match(routes.get('/questions'), /No open questions/);
    assert.doesNotMatch(srv.output(), /couldn't use/, 'no settings problems to report');
  } finally { srv.stop(); }
});

test('a folder with an odd name is a book: the home link and its page round-trip', async () => {
  const name = 'What? #1';
  const srv = await serve('empty', 4797, Object.fromEntries(['One', 'Two', 'Three'].map(t => [`${name}/${t}.md`, `${t} page.`])));
  try {
    const home = await (await fetch(srv.base + '/')).text();
    const href = home.match(/href="(\/book\/[^"]*)"/)?.[1];
    assert.ok(href, 'home links to the book');
    assert.equal(href, '/book/' + encodeURIComponent(name));
    const res = await fetch(srv.base + href);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<h1>What\? #1<\/h1>/);
  } finally { srv.stop(); }
});

test('an empty vault answers every route, says it is empty, and has an empty cloud', async () => {
  const srv = await serve('empty', 4799);
  try {
    const routes = await everyRoute(srv.base);
    assertComplete(routes, { threads: false });
    assert.match(routes.get('/'), /no notes in this vault yet/);
    assert.doesNotMatch(routes.get('/'), /class="spine"|href="\/wander"/);
    assert.equal(routes.get('/api/cloud'), '200\n' + JSON.stringify({ nodes: [], edges: [], threads: [], books: [] }));
    assert.doesNotMatch(routes.get('/cloud'), /cloud\.js/, 'no cloud to draw');
    assert.match(routes.get('/history'), /Nothing has happened in the vault yet/);
  } finally { srv.stop(); }
});

// ---------- default books ----------

const FOLDERS = () => [
  note('Start here.md', 'Begin with [[Compost]].'),
  note('Garden/Compost.md', 'Turn it. See [[Autumn Clearing]].', 1),
  note('Garden/Watering.md', 'Deeply.', 2),
  note('Garden/Seasons/Spring Sowing.md', 'Thinly.', 3),
  note('Garden/Seasons/Autumn Clearing.md', 'Cover the beds.', 4),
  note('Workshop/Sharpening.md', 'At the stone.', 5),
  note('Workshop/Planing.md', 'With the grain. After [[Sharpening]].', 6),
  note('Workshop/Glue Ups.md', 'Dry-fit first.', 7),
  note('Kitchen/Bread.md', 'Two notes are not a book.', 8),
  note('Kitchen/Soup.md', 'Nor is this.', 9),
];

test('with no books setting, top-level folders of three or more notes become books', () => {
  const v = bind(FOLDERS());
  assert.deepEqual(booksOf(v).map(b => [b.folder, b.name, b.colour]), [['Garden', 'Garden', DEFAULT_CLOTHS[0][0]], ['Workshop', 'Workshop', DEFAULT_CLOTHS[1][0]]]);
  assert.deepEqual(bookTitles(v), [], 'no note is a folder book');
  const garden = bookOf(v, 'Garden');
  assert.equal(garden.map, null);
  assert.deepEqual(garden.chapters.map(c => [c.title, c.index, c.pages.map(p => p.title)]), [
    ['Pages', 0, ['Compost', 'Watering']],
    ['Seasons', 1, ['Autumn Clearing', 'Spring Sowing']],
  ]);
  assert.deepEqual(bookOf(v, 'Workshop').chapters.map(c => c.title), ['Pages']);
  assert.equal(bookOf(v, 'garden').title, 'Garden', 'a folder book opens without regard to case');
  assert.equal(bookOf(v, 'Kitchen'), null);
  assert.deepEqual(shelvesOf(v, 'Spring Sowing').map(s => [s.book.title, s.chapter.title]), [['Garden', 'Seasons']]);
  const ctx = contextOf(v, 'book:Garden:0', 'Watering');
  assert.equal(ctx.next.note.title, 'Autumn Clearing');
  assert.equal(ctx.nextChapter, 'Seasons');
  assert.equal(ctx.href, '/book/Garden#ch-0');
  assert.equal(history(v).find(h => h.note.title === 'Planing').book, 'Workshop');
  const legend = pages.historyPage(v).match(/<ul class="legend">(.*?)<\/ul>/s)[1];
  assert.deepEqual([...legend.matchAll(/<i class="(s\d)"><\/i>([^<]+?) <span/g)].map(m => [m[1], m[2]]), [['s1', 'Garden'], ['s2', 'Workshop'], ['s0', 'In no book']]);
  const g = cloudGraph(v);
  assert.deepEqual(g.books.map(b => b.title), ['Garden', 'Workshop']);
  assert.ok(g.nodes.every(n => !n.hub));
  assert.ok(pages.bookPage(v, STATE, 'Garden').includes('<h1>Garden</h1>'));
});

test('a folder book does not claim a note that shares its name', () => {
  const v = bind([...FOLDERS(), note('Garden.md', 'A note about gardens.')]);
  assert.equal(pages.notePage(v, STATE, v.resolve('Garden'), '', false).includes('<h1>Garden</h1>'), true);
  assert.equal(cloudGraph(v).nodes.find(n => n.t === 'Garden').hub, false);
  assert.equal(bookOf(v, 'Garden').folder, 'Garden');
});

test('maps of content win over folders, in title order, and read without "MOC"', () => {
  const v = bind([
    ...FOLDERS(),
    note('Maps/Workshop MOC.md', '---\ntype: moc\n---\n## Tools\n- [[Sharpening]]\n'),
    note('Maps/Garden Map.md', '---\ntype: moc\n---\n## Beds\n- [[Compost]]\n'),
  ]);
  assert.deepEqual(booksOf(v).map(b => [b.note, b.name]), [['Garden Map', 'Garden'], ['Workshop MOC', 'Workshop']]);
  assert.deepEqual(books(v).map(b => b.chapters.map(c => c.title)), [['Beds'], ['Tools']]);
});

test('an empty books setting wins; a broken one is reported and falls back to the default books', () => {
  const dir = (yaml) => { const d = fs.mkdtempSync(path.join(process.env.READING_ROOM_DATA, 'v-')); fs.writeFileSync(path.join(d, 'reading-room.yaml'), yaml); return loadSettings(d).settings; };
  assert.deepEqual(booksOf(bind(FOLDERS(), dir('books: []\n'))), []);
  const d = fs.mkdtempSync(path.join(process.env.READING_ROOM_DATA, 'v-'));
  fs.writeFileSync(path.join(d, 'reading-room.yaml'), 'books: Garden\n');
  const loaded = loadSettings(d);
  assert.match(loaded.problems.join('\n'), /books: should be a list/);
  assert.deepEqual(booksOf(bind(FOLDERS(), loaded.settings)).map(b => b.folder), ['Garden', 'Workshop']);
  assert.deepEqual(booksOf(bind(FOLDERS(), dir('words:\n  computer: laptop\n'))).map(b => b.folder), ['Garden', 'Workshop']);
  assert.deepEqual(booksOf(bind(FOLDERS(), dir('books:\n  - note: Start here\n    colour: "#335577"\n'))).map(b => b.note), ['Start here']);
});

test('a vault with more than eight candidate folders keeps the first eight, each its own colour', () => {
  const notes = [];
  for (let i = 1; i <= 10; i++) for (let k = 1; k <= 3; k++) notes.push(note(`Folder ${String(i).padStart(2, '0')}/Note ${i}-${k}.md`, 'Text.'));
  const v = bind(notes);
  const bs = booksOf(v);
  assert.equal(bs.length, 8);
  assert.match(pages.homePage(v, STATE, null), /class="shelf shelf-snug"/, 'eight spines narrow to fit');
  assert.equal(new Set(bs.map(b => b.colour)).size, 8);
  assert.ok(bs.every(b => /^#[0-9A-F]{6}$/i.test(b.light)));
});

// ---------- zero notes, one note (Review Focus 4) ----------

test('zero notes: home, history and the cloud data render', () => {
  const v = bind([]);
  assert.deepEqual(cloudGraph(v), { nodes: [], edges: [], threads: [], books: [] });
  assert.match(pages.homePage(v, STATE, null), /no notes in this vault yet/);
  assert.match(pages.historyPage(v), /Nothing has happened in the vault yet/);
});

test('one note: finite position and birth time, and every page renders', () => {
  const v = bind([note('Alone.md', 'Just me.')]);
  const g = cloudGraph(v);
  assert.equal(g.nodes.length, 1);
  assert.ok(g.nodes[0].p.every(Number.isFinite));
  assert.equal(g.nodes[0].a, T0);
  assert.match(pages.homePage(v, STATE, v.resolve('Alone')), /Alone/);
  assert.match(pages.historyPage(v), /Alone/);
  assert.ok(pages.notePage(v, STATE, v.resolve('Alone'), '', false));
});

test('one note that is a map: no pages, yet its birth time is finite', () => {
  const v = bind([note('Only Map.md', '---\ntype: moc\n---\n## Empty\n')]);
  const g = cloudGraph(v);
  assert.ok(g.nodes.every(n => Number.isFinite(n.a) && n.p.every(Number.isFinite)));
  assert.ok(pages.homePage(v, STATE, null));
});

test('every cloud node has a finite birth time with default settings and no date field', () => {
  const v = bind([...FOLDERS(), note('Maps/Garden Map.md', '---\ntype: moc\n---\n## Beds\n- [[Compost]]\n', 20)]);
  const g = cloudGraph(v);
  assert.ok(g.nodes.length > 5);
  for (const n of g.nodes) assert.ok(Number.isFinite(n.a), `${n.t} has a birth time`);
  assert.equal(g.nodes.find(n => n.t === 'Planing').a, T0 + 6 * 864e5, 'taken from the file');
  assert.equal(g.nodes.find(n => n.t === 'Garden Map').a, T0, 'a book note takes the first page\'s time');
});

// ---------- hidden when empty, shown when there ----------

test('the drawer shows books, threads, questions and voices only when there are some', () => {
  const v = bind(FOLDERS());
  const html = pages.contentsFragment(v, STATE, 'Compost', '');
  assert.match(html, /The two books/);
  assert.doesNotMatch(html, />Threads</);
  assert.doesNotMatch(html, /href="\/questions"|href="\/voices"/);
  assert.match(html, /href="\/wander"/);
  const empty = pages.contentsFragment(bind([]), STATE, '', '');
  assert.doesNotMatch(empty, /The books|Threads|href="\/wander"/);
  const full = bind([
    ...FOLDERS(),
    note('Why wait.md', '---\ntype: question\nsources: [Seneca]\n---\nIs waiting a skill?'),
  ], { ...loadSettings(path.join(REPO, 'test/fixtures/empty')).settings, threads: [{ id: 'hands', title: 'With your hands', notes: ['Sharpening', 'Planing'] }] });
  const fullHtml = pages.contentsFragment(full, STATE, 'Compost', '');
  assert.match(fullHtml, /<h2 class="quiet">Threads<\/h2>/);
  assert.match(fullHtml, /href="\/questions"/);
  assert.match(fullHtml, /href="\/voices"/);
});

test('the voices room lists "everyone" only when someone is left over', () => {
  const settings = { ...loadSettings(path.join(REPO, 'test/fixtures/empty')).settings };
  settings.rooms = { ...settings.rooms, groups: [{ key: 'outside', heading: 'From outside' }] };
  const v = bind([note('A.md', '---\nsources: [Seneca]\n---\nText.')], settings);
  const html = pages.voicesPage(v);
  assert.match(html, /From outside/);
  assert.doesNotMatch(html, /Everyone/);
});
