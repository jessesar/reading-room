import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-questions-'));
process.env.READING_ROOM_DATA = tmp;

const { parseNote, build } = await import('../src/vault.js');
const { loadSettings, bindSettings, isPage } = await import('../src/settings.js');
const { heldQuestions, todaysPage, neighboursOf, history, logEntries, newOnShelves } = await import('../src/library.js');
const { questionsPage, historyPage, homePage } = await import('../src/pages.js');
const { cloudGraph } = await import('../src/cloud.js');

const BACKROOM = { folders: ['_templates'], files: ['journal.md'] };
const note = (rel, text) => parseNote(rel, text, BACKROOM);
const NOTES = () => [
  note('Garden Map.md', '---\ntype: map\n---\n# Garden Map\n\n## Beds\n- [[Slow Mornings]]\n- [[Why Wait]]\n'),
  note('Slow Mornings.md', '---\ntype: reflection\nadded: 2026-03-02\n---\nMornings.\n'),
  note('Why Wait.md', '---\ntype: query\nstatus: open\ncheck: 2026-01-15\n---\nOpen and ripe.\n'),
  note('What Next.md', '---\ntype: query\nstatus: seedling\ncheck: 2099-01-15\n---\nA seed.\n'),
  note('Half Sure.md', '---\ntype: query\nstatus: half-answered\n---\nPartly.\n'),
  note('Done Deal.md', '---\ntype: query\nstatus: closed\n---\nSettled.\n'),
  note('Loose Thought.md', 'No type at all.\n'),
  note('journal.md', '# Journal\n\n## 2026-03-02 / A walk\nLinked [[Slow Mornings]] and [[Garden Map]].\n\n## 2026-03-04 / Rain\nNothing linked.\n\n## Other heading\n[[Why Wait]]\n'),
];
function vaultWith(yamlText) {
  const dir = fs.mkdtempSync(path.join(tmp, 'v-'));
  if (yamlText != null) fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
  const { settings, problems } = loadSettings(dir);
  return bindSettings(build(NOTES()), settings, problems);
}
const BOOKS = `books:\n  - { note: Garden Map, colour: "#2F4260" }\n`;
const QUESTIONS = `${BOOKS}
questions:
  types: [query]
  settled: { query: [closed] }
  seed: [seedling]
  partly: [half]
  review: check
  title: Things I wonder
  lede: What is still open.
`;
const titles = (ns) => ns.map(n => n.title);

test('questions: with no settings only "question" notes count, none are ripe, and the words are neutral', () => {
  const v = vaultWith(null);
  assert.deepEqual(heldQuestions(v, new Date('2026-06-01')).total, 0);
  const html = questionsPage(v);
  assert.match(html, /<h1>Open questions<\/h1>/);
  assert.match(html, /The questions still open in your notes\./);
  assert.doesNotMatch(html, /holding/);
});

test('questions: the types, settled words, seeds and review month come from settings', () => {
  const v = vaultWith(QUESTIONS);
  assert.deepEqual(v.settingsProblems, []);
  const q = heldQuestions(v, new Date('2026-06-01T12:00:00'));
  assert.deepEqual(titles(q.ripe), ['Why Wait']);
  assert.deepEqual(titles(q.open), ['Half Sure']);
  assert.deepEqual(titles(q.seeds), ['What Next']);
  assert.equal(q.total, 3);
  const html = questionsPage(v);
  assert.match(html, /<h1>Things I wonder<\/h1>/);
  assert.match(html, /What is still open\./);
  assert.match(html, /partly settled/);
  assert.match(homePage(v, { opened: {}, read: {}, today: null }, null), /Things I wonder/);
});

test('questions: the cloud haze follows them: open 1, partly 0.5, settled 0', () => {
  const g = cloudGraph(vaultWith(QUESTIONS));
  const q = Object.fromEntries(g.nodes.map(n => [n.t, n.q]));
  assert.equal(q['Why Wait'], 1);
  assert.equal(q['Half Sure'], 0.5);
  assert.equal(q['Done Deal'], 0);
  assert.equal(q['Slow Mornings'], 0);
});

test('questions: mistakes are reported and the defaults kept', () => {
  const v = vaultWith('questions:\n  types: nope\n  review: 3\n  colour: red\n');
  assert.equal(v.settingsProblems.length, 3);
  assert.deepEqual(v.settings.questions.types, ['question']);
});

test("today: limited to the types you name, stable through the day; otherwise any page", () => {
  const day = new Date('2026-12-04T09:00:00');
  const v = vaultWith(`${BOOKS}today:\n  types: [reflection]\n`);
  const state = { opened: {}, read: {}, today: null };
  assert.equal(todaysPage(v, state, day).note.title, 'Slow Mornings');
  assert.equal(todaysPage(v, state, new Date('2026-12-04T22:00:00')).note.title, 'Slow Mornings');
  const any = new Set();
  for (let d = 1; d < 28; d++) any.add(todaysPage(vaultWith(BOOKS), { opened: {}, read: {}, today: null }, new Date(2026, 11, d)).note.title);
  assert.ok(!any.has('Garden Map'), 'a book is never the page of the day');
  assert.ok(any.size > 1);
});

test('neighbours: the heading comes from settings, with a neutral default', () => {
  const asked = vaultWith(`${BOOKS}neighbours:\n  query: More to wonder about\n`);
  assert.equal(neighboursOf(asked, asked.resolve('Why Wait'), '').label, 'More to wonder about');
  const plain = vaultWith(BOOKS);
  assert.equal(neighboursOf(plain, plain.resolve('Why Wait'), '').label, 'Others of this kind');
  assert.equal(neighboursOf(plain, plain.resolve('Garden Map'), ''), null);
});

test('pages: a book is never a page; requireType also leaves out notes with no type', () => {
  const loose = vaultWith(BOOKS);
  assert.equal(isPage(loose, loose.resolve('Garden Map')), false);
  assert.equal(isPage(loose, loose.resolve('Loose Thought')), true);
  assert.equal(isPage(loose, loose.resolve('journal')), false);
  const strict = vaultWith(`${BOOKS}pages:\n  requireType: true\n`);
  assert.equal(isPage(strict, strict.resolve('Loose Thought')), false);
  assert.equal(isPage(strict, strict.resolve('Why Wait')), true);
  for (const x of [loose, strict]) for (const n of x.library) n.mtime = Date.now();
  assert.ok(titles(newOnShelves(loose, { opened: {} }).map(x => x.note)).includes('Loose Thought'));
  assert.ok(!titles(newOnShelves(strict, { opened: {} }).map(x => x.note)).includes('Loose Thought'));
});

test('history: the date field and the log come from settings', () => {
  const none = vaultWith(BOOKS);
  assert.deepEqual(logEntries(none), []);
  assert.doesNotMatch(historyPage(none), /recorded in its log/);
  const v = vaultWith(`${BOOKS}history:
  dateField: added
  log:
    file: journal.md
    heading: '^##\\s+(\\d{4}-\\d{2}-\\d{2})\\s*/\\s*(.+?)\\s*$'
    noun: walk
    plural: walks
`);
  assert.deepEqual(v.settingsProblems, []);
  const entries = logEntries(v);
  assert.deepEqual(entries.map(e => [e.date, e.title, titles(e.pages)]), [['2026-03-02', 'A walk', ['Slow Mornings']], ['2026-03-04', 'Rain', []]]);
  const day = history(v).find(h => h.note.title === 'Slow Mornings');
  assert.equal(new Date(day.at).toISOString().slice(0, 10), '2026-03-02');
  const html = historyPage(v);
  assert.match(html, /the walks recorded in its log/);
  assert.match(html, /A walk/);
  assert.deepEqual(vaultWith(`${BOOKS}history:\n  log: { file: journal.md }\n`).settingsProblems.length, 1);
});
