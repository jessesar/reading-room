import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-threads-'));
process.env.READING_ROOM_DATA = tmp;

const { parseNote, build } = await import('../src/vault.js');
const { loadSettings, bindSettings } = await import('../src/settings.js');
const { readingPaths, pathOf } = await import('../src/library.js');
const pages = await import('../src/pages.js');
const { pathPage } = pages;
const ask = await import('../src/ask.js');

const BACKROOM = { folders: [], files: [] };
const NOTES = [
  ['A.md', 'Alpha.'], ['B.md', 'Beta.'], ['C.md', 'Gamma.'],
].map(([rel, body]) => parseNote(rel, `---\ntype: idea\n---\n${body}\n`, BACKROOM));

function vaultWith(yamlText, files = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'v-'));
  if (yamlText != null) fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  const { settings, problems } = loadSettings(dir);
  return bindSettings(build(NOTES), settings, problems, dir);
}

const INLINE = `
threads:
  - id: first
    title: First thread
    about: Where to start.
    notes: [A, Missing Page, B]
`;

test('no threads setting means no threads', () => {
  assert.deepEqual(readingPaths(vaultWith(null)), []);
});

test('threads load from the settings, in order, with their id, title and about', () => {
  const v = vaultWith(INLINE);
  assert.deepEqual(v.settingsProblems, []);
  const [t] = readingPaths(v);
  assert.equal(t.id, 'first');
  assert.equal(t.title, 'First thread');
  assert.equal(t.about, 'Where to start.');
  assert.deepEqual(t.notes, ['A', 'Missing Page', 'B']);
  assert.equal(pathOf(v, 'first').title, 'First thread');
  assert.equal(pathOf(v, 'nope'), null);
});

test('an unknown note title stays in the thread and shows as not written yet, without a problem', () => {
  const v = vaultWith(INLINE);
  assert.deepEqual(v.settingsProblems, []);
  const html = pathPage(v, { read: {} }, pathOf(v, 'first'));
  assert.match(html, /Missing Page<\/span><span class="sub">Not written yet/);
  assert.match(html, /href="[^"]*A[^"]*"/);
});

test('threads load from a file in the vault, and again when it changes', () => {
  const file = 'meta/threads.yaml';
  const v = vaultWith('threads:\n  file: meta/threads.yaml\n', { [file]: '- id: one\n  title: One\n  notes: [A]\n' });
  assert.deepEqual(v.settingsProblems, []);
  assert.deepEqual(readingPaths(v).map(t => t.id), ['one']);
  const full = path.join(v.vaultDir, file);
  fs.writeFileSync(full, '- id: one\n  title: One\n  notes: [A]\n- id: two\n  title: Two\n  notes: [B, C]\n');
  assert.deepEqual(readingPaths(v).map(t => t.id), ['one', 'two']);
});

test('a threads file may be JSON', () => {
  const v = vaultWith('threads:\n  file: t.json\n', { 't.json': JSON.stringify([{ id: 'j', title: 'J', notes: ['A'] }]) });
  assert.deepEqual(readingPaths(v).map(t => t.id), ['j']);
});

test('reading a threads file writes nothing', () => {
  const v = vaultWith('threads:\n  file: t.yaml\n', { 't.yaml': '- id: a\n  title: A\n  notes: [A]\n' });
  const before = fs.readdirSync(v.vaultDir, { recursive: true }).sort();
  const stamp = fs.statSync(path.join(v.vaultDir, 't.yaml')).mtimeMs;
  readingPaths(v);
  assert.deepEqual(fs.readdirSync(v.vaultDir, { recursive: true }).sort(), before);
  assert.equal(fs.statSync(path.join(v.vaultDir, 't.yaml')).mtimeMs, stamp);
});

test('a file path that leaves the vault is a settings problem', () => {
  for (const file of ['../outside.yaml', '/etc/hosts', 'a/../../x.yaml']) {
    const v = vaultWith(`threads:\n  file: ${file}\n`);
    assert.match(v.settingsProblems.join('\n'), /threads: .*inside your vault/, file);
    assert.deepEqual(readingPaths(v), []);
  }
});

test('a file that is a link out of the vault is refused', () => {
  const outside = path.join(tmp, 'outside.yaml');
  fs.writeFileSync(outside, '- id: x\n  title: X\n  notes: [A]\n');
  const v = vaultWith('threads:\n  file: link.yaml\n');
  fs.symlinkSync(outside, path.join(v.vaultDir, 'link.yaml'));
  const r = bindSettings(build(NOTES), loadSettings(v.vaultDir).settings, [], v.vaultDir);
  assert.match(r.settingsProblems.join('\n'), /outside your vault/);
  assert.deepEqual(readingPaths(r), []);
});

test('a missing or broken threads file is a problem, not a crash', () => {
  assert.match(vaultWith('threads:\n  file: nope.yaml\n').settingsProblems.join('\n'), /couldn't read nope\.yaml/);
  assert.match(vaultWith('threads:\n  file: t.yaml\n', { 't.yaml': 'a: [unclosed' }).settingsProblems.join('\n'), /isn't valid YAML/);
  assert.match(vaultWith('threads:\n  file: t.yaml\n', { 't.yaml': '- title: no id\n  notes: [A]\n' }).settingsProblems.join('\n'), /needs an "id"/);
});

test('bad threads are reported and the good ones kept', () => {
  const v = vaultWith('threads:\n  - id: ok\n    title: Ok\n    notes: [A]\n  - id: ok\n    title: Again\n    notes: [B]\n  - id: bad\n    title: Bad\n');
  assert.deepEqual(readingPaths(v).map(t => t.id), ['ok']);
  const msg = v.settingsProblems.join('\n');
  assert.match(msg, /listed twice/);
  assert.match(msg, /"bad" needs "notes"/);
});

test('the librarian describes voices from the settings, and the devices from the words', () => {
  const plain = vaultWith(null);
  assert.match(ask.systemPrompt(plain), /Each page says whose voice it is: the page's type, if it has one\. Say whose view/);
  const mine = vaultWith('librarian:\n  voices: the reader, a book, a friend.\nwords:\n  computer: Mac\n  tablet: iPad\n');
  const text = ask.systemPrompt(mine);
  assert.match(text, /whose voice it is: the reader, a book, a friend\. Say whose view/);
  assert.match(text, /read on their iPad\. You are a small language model running on their own Mac\./);
  assert.match(vaultWith('librarian:\n  voices: ""\n').settingsProblems.join('\n'), /"voices" should be one short line/);
});

test('gap types limit where the librarian looks for gaps', () => {
  const gap = parseNote('G.md', '---\ntype: idea\n---\n> [!gap] later\n', BACKROOM);
  const other = parseNote('H.md', '---\ntype: quote\n---\n> [!gap] later\n', BACKROOM);
  const make = (yamlText) => {
    const dir = fs.mkdtempSync(path.join(tmp, 'g-'));
    if (yamlText) fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
    const { settings, problems } = loadSettings(dir);
    return bindSettings(build([gap, other]), settings, problems, dir);
  };
  const focus = (v) => ask.withHints(v, 'ask me a question', [], null, () => 0).focus?.title;
  assert.ok(['G', 'H'].includes(focus(make(null))));
  assert.equal(focus(make('librarian:\n  gapTypes: [quote]\n')), 'H');
  assert.equal(focus(make('librarian:\n  gapTypes: [idea]\n')), 'G');
});

test('the librarian keeps voices apart in the words from librarian.apart', () => {
  assert.match(ask.systemPrompt(vaultWith(null)), /Say whose view something is\. Never present a source's claim as the reader's own, or as fact\.\n/);
  assert.match(ask.systemPrompt(vaultWith('librarian:\n  apart: Keep the friend apart from the reader.\n')), /Say whose view something is\. Keep the friend apart from the reader\.\n/);
  assert.match(vaultWith('librarian:\n  apart: ""\n').settingsProblems.join('\n'), /"apart" should be one short sentence/);
});

test('the back room lede comes from backroom.lede', () => {
  const { backroomPage } = pages;
  assert.match(backroomPage(vaultWith(null)), /<p class="lede">Working files kept out of the library: templates, logs and the like\. They are here when you want them\.<\/p>/);
  assert.match(backroomPage(vaultWith('backroom:\n  lede: Odds and ends.\n')), /<p class="lede">Odds and ends\.<\/p>/);
  assert.match(vaultWith('backroom:\n  lede: ""\n').settingsProblems.join('\n'), /"lede" should be one short sentence/);
});

test('a threads file that is a folder or too big is a problem', () => {
  assert.match(vaultWith('threads:\n  file: d\n', { 'd/x.txt': 'x' }).settingsProblems.join('\n'), /isn't a file/);
  assert.match(vaultWith('threads:\n  file: big.yaml\n', { 'big.yaml': '#' + 'x'.repeat(1_100_000) }).settingsProblems.join('\n'), /too big/);
});
