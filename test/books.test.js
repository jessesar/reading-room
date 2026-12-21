import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

process.env.READING_ROOM_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-books-'));

const { parseNote, build } = await import('../src/vault.js');
const { bindSettings, loadSettings, countWord, lighten, bookTitles, isBook } = await import('../src/settings.js');
const { books, voiceOf } = await import('../src/library.js');
const { hrefFor, renderMarkdown } = await import('../src/render.js');
const { cloudGraph } = await import('../src/cloud.js');
const pages = await import('../src/pages.js');

// A back room like a vault with working files at its root and in a few folders.
const BACKROOM = { folders: ['.meta', '_templates', 'models', 'projects'], files: ['README.md', 'CLAUDE.md', 'hot.md', 'log.md'] };
const note = (rel, text) => parseNote(rel, text, BACKROOM);
const book = (n, hex = '#335577') => ({ note: n, name: n.replace(/ Map$/, ''), colour: hex, light: '#99AACC' });
const STATE = { opened: {}, read: {}, last: null, today: null };

function vaultOf(bookList, extra = []) {
  const v = build([
    note('Ideas Map.md', '---\ntype: moc\n---\n# Ideas Map\n\n## Start\n- [[Days Map]] — another book\n- [[Ideas Map]] — itself\n- [[Slow Thinking]]\n'),
    note('Days Map.md', '---\ntype: moc\n---\n# Days Map\n\n## Mornings\n- [[Early Light]]\n'),
    note('Making Map.md', '---\ntype: moc\n---\n# Making Map\n\n## Hands\n- [[Planing by Hand]]\n'),
    note('Slow Thinking.md', '---\ntype: concept\ndate_processed: 2026-03-02\n---\nA slow thought.\n'),
    note('Early Light.md', '---\ntype: concept\ndate_processed: 2026-03-03\n---\nMorning.\n'),
    note('Planing by Hand.md', '---\ntype: concept\ndate_processed: 2026-03-04\n---\nWood.\n'),
    note('Loose Note.md', '---\ntype: concept\ndate_processed: 2026-03-05\n---\nIn no book.\n'),
    ...extra,
  ]);
  const problems = [];
  return bindSettings(v, { books: bookList }, problems);
}

const three = () => vaultOf([book('Ideas Map', '#224466'), book('Days Map', '#664455'), book('Making Map', '#445566')]);

test('three books make three spines and "The three books"', () => {
  const v = three();
  const html = pages.homePage(v, STATE, v.resolve('Slow Thinking'));
  assert.equal((html.match(/class="spine"/g) || []).length, 3);
  assert.match(html, /The three books/);
  assert.doesNotMatch(html, /four/);
  assert.deepEqual(books(v).map(b => b.name), ['Ideas', 'Days', 'Making']);
  assert.match(pages.homePage(v, STATE, null), /--cloth:#224466/);
});

test('the drawer heading counts the books too', () => {
  const v = three();
  assert.match(pages.contentsFragment(v, STATE, 'Slow Thinking', ''), /The three books/);
});

test('a map that links another book, or itself, does not list them as pages', () => {
  const v = three();
  const ideas = books(v).find(b => b.title === 'Ideas Map');
  const titles = ideas.chapters.flatMap(c => c.pages.map(p => p.title));
  assert.deepEqual(titles, ['Slow Thinking']);
});

test('books open at /book/, other notes at /p/, and the renderer agrees', () => {
  const v = three();
  assert.equal(hrefFor(v.resolve('Days Map'), null, v), '/book/Days%20Map');
  assert.equal(hrefFor(v.resolve('Slow Thinking'), 'Part one', v), '/p/Slow%20Thinking#part-one');
  assert.equal(hrefFor(v.resolve('Days Map')), '/p/Days%20Map'); // without the vault, every note is a page
  const html = renderMarkdown('See [[Days Map]] and [[Slow Thinking]] and [x](Days%20Map.md).', { vault: v, title: 'X' });
  assert.match(html, /href="\/book\/Days%20Map"/);
  assert.match(html, /href="\/p\/Slow%20Thinking"/);
  assert.equal((html.match(/\/book\/Days%20Map/g) || []).length, 2);
  assert.match(pages.homePage(v, STATE, v.resolve('Days Map')), /class="today-title" href="\/book\/Days%20Map"/);
});

test('a book whose note does not exist is skipped and reported by name', () => {
  const v = vaultOf([book('Ideas Map'), book('Nowhere Map'), book('Days Map')]);
  assert.deepEqual(bookTitles(v), ['Ideas Map', 'Days Map']);
  assert.deepEqual(v.settingsProblems, ['books: no note called "Nowhere Map"']);
  assert.match(pages.homePage(v, STATE, null), /The two books/);
});

test('titles match without regard to case and are stored as the note is titled', () => {
  const v = vaultOf([book('days map')]);
  assert.deepEqual(bookTitles(v), ['Days Map']);
  assert.ok(isBook(v, 'Days Map'));
});

test('history has one series per book in order, then "In no book"', () => {
  const v = three();
  const html = pages.historyPage(v);
  const legend = html.match(/<ul class="legend">(.*?)<\/ul>/s)[1];
  const found = [...legend.matchAll(/<i class="(s\d)"><\/i>([^<]+?) <span/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(found, [['s1', 'Ideas'], ['s2', 'Days'], ['s3', 'Making'], ['s0', 'In no book']]);
});

test('an empty books setting means no books: no shelf, and nothing crashes', () => {
  const v = vaultOf([]);
  assert.deepEqual(books(v), []);
  assert.doesNotMatch(pages.homePage(v, STATE, v.resolve('Slow Thinking')), /The books|class="shelf/);
  assert.ok(pages.historyPage(v));
  assert.deepEqual(cloudGraph(v).books, []);
  assert.equal(hrefFor(v.resolve('Days Map'), null, v), '/p/Days%20Map');
});

test('the voice for a map says how many books there are', () => {
  assert.equal(voiceOf(three(), three().resolve('Ideas Map')).text, 'One of the three books');
});

test('count words run one to eight, then numerals', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12].map(countWord), ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', '9', '12']);
});

test('the cloud carries each book with its nebula colour, and copes with more than four', () => {
  const g = cloudGraph(three());
  assert.deepEqual(g.books.map(b => [b.title, b.name, b.cloth, b.nebula]), [
    ['Ideas Map', 'Ideas', '#224466', '#99AACC'], ['Days Map', 'Days', '#664455', '#99AACC'], ['Making Map', 'Making', '#445566', '#99AACC'],
  ]);
  const many = [];
  const extra = [];
  for (let i = 1; i <= 6; i++) { many.push(book(`Book ${i}`)); extra.push(note(`Book ${i}.md`, `---\ntype: moc\n---\n# Book ${i}\n\n## A\n- [[Slow Thinking]]\n`)); }
  const v = vaultOf(many, extra);
  const g6 = cloudGraph(v);
  assert.equal(g6.books.length, 6);
  assert.ok(g6.nodes.every(n => n.p.every(Number.isFinite)));
});

// ---------- the setting itself ----------

function load(yamlText) {
  const dir = fs.mkdtempSync(path.join(process.env.READING_ROOM_DATA, 'v-'));
  fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
  return loadSettings(dir);
}

test('a book needs a note and a colour; the name and nebula colour have defaults', () => {
  const { settings, problems } = load('books:\n  - note: Days Map\n    colour: "#336699"\n');
  assert.deepEqual(problems, []);
  assert.deepEqual(settings.books, [{ note: 'Days Map', name: 'Days Map', colour: '#336699', light: lighten('#336699') }]);
  assert.match(lighten('#336699'), /^#[0-9A-F]{6}$/);
});

test('bad entries are dropped one by one and named', () => {
  const { settings, problems } = load('books:\n  - note: A\n    colour: red\n  - colour: "#112233"\n  - note: B\n    colour: "#112233"\n  - note: b\n    colour: "#112233"\n');
  assert.deepEqual(settings.books.map(b => b.note), ['B']);
  assert.equal(problems.length, 3);
  assert.ok(problems.every(p => p.startsWith('books: ')));
  assert.match(problems[0], /"A" needs a "colour"/);
});

test('books that are not a list are reported and left as if unset (the default books apply)', () => {
  const { settings, problems } = load('books: Days Map\n');
  assert.equal(settings.books, null);
  assert.match(problems[0], /^books: should be a list/);
});

test('only eight books are used', () => {
  const list = Array.from({ length: 10 }, (_, i) => `  - note: N${i}\n    colour: "#112233"\n`).join('');
  const { settings, problems } = load('books:\n' + list);
  assert.equal(settings.books.length, 8);
  assert.equal(problems.length, 2);
});
