// Vaults that name things their own way: a `kind` instead of a `type`, a
// `state` instead of a `status`; books that are folders; people grouped by name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-fields-'));
process.env.READING_ROOM_DATA = tmp;

const { parseNote, build } = await import('../src/vault.js');
const { loadSettings, bindSettings, isPage, booksOf, DEFAULTS } = await import('../src/settings.js');
const { heldQuestions, todaysPage, neighboursOf, books, bookOf } = await import('../src/library.js');
const { voiceOf } = await import('../src/voices.js');
const { cloudGraph } = await import('../src/cloud.js');
const { homePage, bookPage, voicesPage } = await import('../src/pages.js');

const note = (rel, text) => parseNote(rel, text, { folders: ['Templates'], files: [] });
const NOTES = () => [
  note('Reading/Four Weeks.md', '---\nkind: book-note\nauthor: Ada Lind\n---\nTime is short.\n'),
  note('Reading/Slow Words.md', '---\nkind: book-note\nauthor: Ada Lind\n---\nRead slowly.\n'),
  note('Reading/Talk with Anna.md', '---\nkind: conversation\nwith: Anna\n---\nWe talked.\n'),
  note('Journal/Morning.md', '---\nkind: journal\n---\nMorning pages.\n'),
  note('Journal/Evening.md', '---\nkind: journal\n---\nEvening pages.\n'),
  note('Journal/Week Two.md', '---\nkind: journal\n---\n[[Rest]]\n'),
  note('Questions/Rest.md', '---\nkind: question\nstate: open\n---\nIs rest earned?\n'),
  note('Questions/Rushing.md', '---\nkind: question\nstate: Answered, in May\n---\nWhat am I rushing toward?\n'),
  note('Questions/Half.md', '---\nkind: question\nstate: partly settled\n---\nHalf.\n'),
  note('Loose.md', 'No frontmatter.\n'),
];
function vaultWith(yamlText) {
  const dir = fs.mkdtempSync(path.join(tmp, 'v-'));
  if (yamlText != null) fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
  const { settings, problems } = loadSettings(dir);
  return bindSettings(build(NOTES()), settings, problems);
}
const titles = (ns) => ns.map(n => n.title);
const STATE = () => ({ opened: {}, read: {}, last: null, today: null });

// ---------- fields ----------

test('fields: type and status by default', () => {
  assert.deepEqual(DEFAULTS.fields, { type: 'type', status: 'status' });
  const v = vaultWith(null);
  assert.equal(v.resolve('Rest').type, null);
  assert.equal(heldQuestions(v).total, 0);
});

test('fields: a vault that says kind and state gets types, questions and the rest', () => {
  const v = vaultWith(`
fields: { type: kind, status: state }
questions:
  settled: { question: [answered] }
  partly: [partly]
pages: { requireType: true }
today: { types: [journal] }
neighbours: { journal: Other days }
voices:
  - when: { type: question }
    key: question
    text: A question
`);
  assert.deepEqual(v.settingsProblems, []);
  assert.equal(v.resolve('Rest').type, 'question');
  const q = heldQuestions(v);
  assert.deepEqual(titles(q.open), ['Half', 'Rest']);
  assert.equal(q.total, 2); // "Answered, in May" is settled: its first word, any case
  assert.equal(isPage(v, v.resolve('Loose')), false);
  assert.equal(isPage(v, v.resolve('Morning')), true);
  assert.equal(todaysPage(v, STATE(), new Date('2026-05-01T09:00:00')).note.type, 'journal');
  assert.equal(neighboursOf(v, v.resolve('Morning'), '').label, 'Other days');
  assert.deepEqual(voiceOf(v, v.resolve('Rest')), { key: 'question', text: 'A question' });
  const g = cloudGraph(v);
  assert.equal(g.nodes.find(n => n.t === 'Half').q, 0.5);
  assert.equal(g.nodes.find(n => n.t === 'Rest').q, 1);
  assert.equal(g.nodes.find(n => n.t === 'Rushing').q, 0);
});

test('fields: the same notes follow whichever settings they are bound with', () => {
  const notes = NOTES();
  const kind = loadSettings(fs.mkdtempSync(path.join(tmp, 'v-'))).settings;
  kind.fields = { type: 'kind', status: 'state' };
  bindSettings(build(notes), kind, []);
  assert.equal(notes.find(n => n.title === 'Rest').type, 'question');
  const plain = loadSettings(fs.mkdtempSync(path.join(tmp, 'v-'))).settings;
  bindSettings(build(notes), plain, []);
  assert.equal(notes.find(n => n.title === 'Rest').type, null);
});

test('fields: mistakes are reported and the default kept', () => {
  const v = vaultWith('fields: { type: "", status: [a], colour: kind }\n');
  assert.deepEqual(v.settingsProblems, [
    'fields: "type" should be the name of a frontmatter field, like kind',
    'fields: "status" should be the name of a frontmatter field, like state',
    'fields: "colour" isn\'t a setting here; use "type" or "status"',
  ]);
  assert.deepEqual(v.settings.fields, { type: 'type', status: 'status' });
  assert.deepEqual(vaultWith('fields: kind\n').settingsProblems, ['fields: should have "type" and "status", each the name of a frontmatter field']);
});

// ---------- folder books ----------

test('books: a folder can be a book, named and coloured, beside a map note', () => {
  const v = vaultWith(`
books:
  - folder: Reading
    name: What I read
    colour: "#55603A"
  - folder: Journal
  - folder: questions
`);
  assert.deepEqual(v.settingsProblems, []);
  assert.deepEqual(booksOf(v).map(b => [b.folder, b.name, b.colour]), [['Reading', 'What I read', '#55603A'], ['Journal', 'Journal', '#7A4458'], ['Questions', 'Questions', '#3E5A4C']]);
  assert.match(booksOf(v)[0].light, /^#[0-9A-F]{6}$/);
  const b = bookOf(v, 'Reading');
  assert.deepEqual(b.chapters.map(c => [c.title, titles(c.pages.map(p => p.note))]), [['Pages', ['Four Weeks', 'Slow Words', 'Talk with Anna']]]);
  const home = homePage(v, STATE(), null);
  assert.match(home, /<a class="spine" href="\/book\/Reading" style="--cloth:#55603A;/);
  assert.match(home, /What I read/);
  assert.ok(bookPage(v, STATE(), 'Reading').includes('Talk with Anna'));
  assert.deepEqual(cloudGraph(v).books.map(x => x.name), ['What I read', 'Journal', 'Questions']);
  assert.equal(books(v).length, 3);
});

test('books: a folder book that names no folder, or a missing one, is reported', () => {
  const v = vaultWith('books:\n  - folder: Nowhere\n  - { note: Rest, folder: Reading, colour: "#112233" }\n  - folder: Journal\n  - folder: journal\n');
  assert.deepEqual(v.settingsProblems, [
    'books: item 2 should have a "note" or a "folder", not both',
    'books: "journal" is listed twice',
    'books: no folder called "Nowhere" with notes in it',
  ]);
  assert.deepEqual(booksOf(v).map(b => b.folder), ['Journal']);
});

test('books: a nested folder makes a book of its own', () => {
  const v = bindSettings(build([...NOTES(), note('Reading/Essays/On Time.md', 'x'), note('Reading/Essays/Old/On Letters.md', 'y')]), loadSettings(vaultDir('books:\n  - folder: Reading/Essays\n')).settings, []);
  assert.deepEqual(v.settingsProblems, []);
  assert.deepEqual(bookOf(v, 'Reading/Essays').chapters.map(c => [c.title, titles(c.pages.map(p => p.note))]), [['Pages', ['On Time']], ['Old', ['On Letters']]]);
});
function vaultDir(yamlText) {
  const dir = fs.mkdtempSync(path.join(tmp, 'v-'));
  fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
  return dir;
}

// ---------- voices grouped by name ----------

test('rooms: a group can name the people in it', () => {
  const v = vaultWith(`
sources: { fields: [author, with] }
rooms:
  groups:
    - { names: [anna], heading: Conversations }
    - { key: outside, heading: Books }
`);
  assert.deepEqual(v.settingsProblems, []);
  const html = voicesPage(v);
  const conv = html.slice(html.indexOf('>Conversations<'), html.indexOf('>Books<'));
  assert.match(conv, /\/voice\/Anna"/);
  assert.doesNotMatch(conv, /Ada Lind/);
  assert.match(html.slice(html.indexOf('>Books<')), /Ada Lind/);
});

test('rooms: a group needs a key or names', () => {
  const v = vaultWith('rooms:\n  groups:\n    - { heading: Nobody }\n    - { names: Anna, heading: Bad }\n    - { names: [Anna], key: session, heading: Both }\n');
  assert.deepEqual(v.settingsProblems, [
    'rooms: groups: item 1 needs a "key" that is one of own, outside, session, question, craft, map, or "names": a list of voices',
    'rooms: groups: item 2 has "names" that aren\'t a list of names',
  ]);
  assert.deepEqual(v.settings.rooms.groups, [{ key: 'session', names: ['Anna'], heading: 'Both' }]);
});

// ---------- round two ----------

test('fields: a voice rule on status reads the remapped field', () => {
  const v = vaultWith(`
fields: { type: kind, status: state }
voices:
  - when: { type: question, status: ^answered }
    key: question
    text: Settled
  - when: { type: question, state: ^open }
    key: question
    text: Still open
`);
  assert.deepEqual(v.settingsProblems, []);
  assert.equal(voiceOf(v, v.resolve('Rushing')).text, 'Settled');
  assert.equal(voiceOf(v, v.resolve('Rest')).text, 'Still open');
});

test('rooms: a group with names takes its people before any key group, wherever it sits', () => {
  const v = vaultWith(`
sources: { fields: [author, with] }
rooms:
  groups:
    - { key: outside, heading: Writers }
    - { names: [Anna], heading: Conversations }
`);
  const html = voicesPage(v);
  assert.ok(html.indexOf('>Writers<') < html.indexOf('>Conversations<'), 'groups keep their order on the page');
  const writers = html.slice(html.indexOf('>Writers<'), html.indexOf('>Conversations<'));
  assert.match(writers, /Ada Lind/);
  assert.doesNotMatch(writers, /\/voice\/Anna"/);
  assert.match(html.slice(html.indexOf('>Conversations<')), /\/voice\/Anna"/);
});

test('books: a book opens at its spine name too; links keep its id', () => {
  const v = vaultWith('books:\n  - { folder: Reading, name: What I read }\n');
  const byName = bookPage(v, STATE(), 'What I read');
  assert.ok(byName, 'the name opens the book');
  assert.equal(byName, bookPage(v, STATE(), 'Reading'));
  assert.equal(bookPage(v, STATE(), 'Nothing like it'), null);
  assert.match(homePage(v, STATE(), null), /href="\/book\/Reading"/);
});
