import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-test-'));
process.env.READING_ROOM_DATA = tmp;

const { parseWikilink, parseNote, subtitleOf, splitFrontmatter, build } = await import('../src/vault.js');
const { renderMarkdown } = await import('../src/render.js');
const { bindSettings, VALIDATORS } = await import('../src/settings.js');
const { bookOf, contextOf, voiceOf, todaysPage, neighboursOf } = await import('../src/library.js');
const { codeMatches, normalizeCode } = await import('../src/auth.js');
const askMod = await import('../src/ask.js');

// A back room like a vault with working files at its root and in a few folders.
const BACKROOM = { folders: ['.meta', '_templates', 'models', 'projects'], files: ['README.md', 'CLAUDE.md', 'hot.md', 'log.md'] };
const note = (rel, text) => parseNote(rel, text, BACKROOM);

function fixture() {
  const v = build([
    note('Garden Map.md', '---\ntype: moc\ntags: [moc]\n---\n# Garden Map\n\nIntro line.\n\n## Cross\n- [[Workshop Map]] — other book.\n- [[Slow Light]]\n## Soil\n### Signals\n- [[Hands Know First]], [[Slow Light]], [[Missing One]]\n### More\n- [[Telling Weeds Apart]]\n'),
    note('Workshop Map.md', '---\ntype: moc\ntags: [moc]\n---\n# Workshop Map\n'),
    note('patterns/Hands Know First.md', '---\ntype: pattern\nsources: [Odile, own practice]\ntags: [pattern]\n---\n# Hands Know First\n\nThe hands know before the head does. More here.\n\n> [!gap] Hand-authored only — unfilled\n> What it feels like.\n\nSee [[Slow Light|slow]] and [[Nowhere]].\n'),
    note('patterns/Slow Light.md', '---\ntype: pattern\ntags: [pattern]\n---\nA light that changes slowly. [[Hands Know First#Signals]]\n'),
    note('concepts/Telling Weeds Apart.md', '---\ntype: concept\nsources: [Hildegard of Bingen]\ntags: [concept]\n---\n> [!contradiction] Disagrees\n> See [[Slow Light]].\n\nTelling weeds apart is a skill.\n'),
    note('sources/Odile.md', '---\ntype: source\nrole: potter\ntags: [source]\n---\nPotter.\n'),
    note('sources/Anselm Grey.md', '---\ntype: source\nrole: teacher\ntags: [source]\n---\nTeacher.\n'),
    note('concepts/Root Memory.md', '---\ntype: concept\nsources: [Odile, Anselm Grey]\ntags: [concept]\n---\nA layer.\n'),
    note('concepts/Only Odile.md', '---\ntype: concept\nsources: [Odile]\ntags: [concept]\n---\nA thing.\n'),
    note('recordings/x/Session.md', '---\ntype: recording\nmode: reading\nspeaker: Odile Marsh (in person)\ntags: [recording]\n---\nWords.\n'),
    note('log.md', '# log\n[[Slow Light]]\n'),
  ]);
  const problems = [];
  const report = (m) => problems.push(m);
  const sources = VALIDATORS.sources({ roleField: 'role', speaker: 'speaker', practitionerRoles: 'potter', skip: '^own practice', voiceTypes: ['source'], personTypes: ['person'] }, report);
  const voices = VALIDATORS.voices(VOICE_RULES, report);
  assert.deepEqual(problems, []);
  return bindSettings(v, { books: [{ note: 'Garden Map', name: 'Garden', colour: '#2F4260', light: '#6E7FE0' }, { note: 'Workshop Map', name: 'Workshop', colour: '#6A3F5A', light: '#C06AB0' }], sources, voices, today: VALIDATORS.today({ types: ['pattern', 'concept'] }, report), neighbours: VALIDATORS.neighbours({ concept: 'Other ideas from teachers and traditions' }, report) }, []);
}

const VOICE_RULES = [
  { when: { type: 'pattern' }, key: 'own', text: { people: 'From your own experience, with {people}', none: 'From your own experience' } },
  { when: { type: 'concept', has: ['teachers', 'practitioners'] }, key: 'outside', text: 'From a teacher or tradition: {teachers}; and from your sessions with {practitioners}' },
  { when: { type: 'concept', has: 'practitioners' }, key: 'session', text: 'From your sessions with {practitioners}' },
  { when: { type: 'concept' }, key: 'outside', text: { teachers: 'From a teacher or tradition: {teachers}', none: 'From a teacher or tradition' } },
  { when: { type: 'source', practitioner: true }, key: 'session', text: '{A role} you have sessions with' },
  { when: { type: 'source' }, key: 'outside', text: '{A role} you learn from' },
  { when: { type: 'recording', mode: '^reading$' }, key: 'session', text: 'A session with {speaker|an unnamed voice}' },
];

test('wikilinks parse target, heading and alias', () => {
  assert.deepEqual(parseWikilink('Note#Head|Shown'), { target: 'Note', heading: 'Head', alias: 'Shown' });
  assert.deepEqual(parseWikilink('folder/Note.md'), { target: 'Note', heading: null, alias: null });
  assert.deepEqual(parseWikilink('Note\\|alias'), { target: 'Note', heading: null, alias: 'alias' });
});

test('frontmatter, comments and the H1 are hidden', () => {
  const n = note('a/B.md', '---\ntype: pattern\ntags: [x]\n---\n# B\n\n<!-- secret -->Visible.\n');
  assert.equal(n.type, 'pattern');
  assert.ok(!n.body.includes('secret'));
  assert.ok(!n.body.includes('# B'));
  assert.deepEqual(splitFrontmatter('no fm').fm, {});
});

test('subtitles skip machinery and take the first sentence', () => {
  assert.equal(subtitleOf('_Provenance: by Claude._\n\nThe real start of the note is here. Second.'), 'The real start of the note is here.');
  assert.equal(subtitleOf('> [!gap]\n> x\n\nThe body, e.g. lungs, reads fast. Next.'), 'The body, e.g. lungs, reads fast.');
  assert.equal(subtitleOf('Cross-graph node. Sits across the maps. More.'), 'Cross-graph node. Sits across the maps.');
  assert.equal(subtitleOf('- [[Thing|The thing]] is a list item.'), 'The thing is a list item.');
});

test('rendering: links peek, dead links are plain, callouts are gentle', () => {
  const v = fixture();
  const n = v.resolve('Hands Know First');
  const html = renderMarkdown(n.body, { vault: v, title: n.title });
  assert.match(html, /<a class="wl" href="\/p\/Slow%20Light" data-peek="Slow Light">slow<\/a>/);
  assert.match(html, /<span class="dead">Nowhere<\/span>/);
  assert.match(html, /<aside class="callout callout-gap"><p class="callout-label">Not yet written — yours to fill<\/p>/);
  assert.ok(!html.includes('Hand-authored'));
  assert.ok(!html.includes('[!gap]'));
  const d = v.resolve('Telling Weeds Apart');
  const dh = renderMarkdown(d.body, { vault: v, title: d.title });
  assert.match(dh, /callout-contradiction/);
  assert.match(dh, /callout-title">Disagrees/);
  const a = v.resolve('Slow Light');
  assert.match(renderMarkdown(a.body, { vault: v, title: a.title }), /href="\/p\/Hands%20Know%20First#signals"/);
});

test('maps become books of chapters; other books are not pages', () => {
  const v = fixture();
  const b = bookOf(v, 'Garden Map');
  assert.deepEqual(b.chapters.map(c => c.title), ['Cross', 'Signals', 'More']);
  assert.deepEqual(b.chapters[0].pages.map(p => p.title), ['Slow Light']);
  assert.deepEqual(b.chapters[1].pages.map(p => [p.title, !!p.note]), [['Hands Know First', true], ['Slow Light', true], ['Missing One', false]]);
  const ctx = contextOf(v, 'book:Garden Map:1', 'Slow Light');
  assert.equal(ctx.prev.note.title, 'Hands Know First');
  assert.equal(ctx.next.note.title, 'Telling Weeds Apart');
  assert.equal(ctx.nextChapter, 'More');
});

test('the pages around a page: its chapter, or others of its kind', () => {
  const v = fixture();
  const ch = neighboursOf(v, v.resolve('Slow Light'), 'book:Garden Map:1');
  assert.equal(ch.label, 'Signals');
  assert.deepEqual(ch.notes.map(n => n.title), ['Hands Know First', 'Slow Light']);
  const kin = neighboursOf(v, v.resolve('Root Memory'), '');
  assert.equal(kin.label, 'Other ideas from teachers and traditions');
  assert.ok(kin.notes.some(n => n.title === 'Only Odile'));
  assert.equal(neighboursOf(v, v.resolve('log'), ''), null);
});

test('backlinks come from notes, and the back room is kept apart', () => {
  const v = fixture();
  assert.ok(v.resolve('log').backroom);
  assert.ok(!v.library.some(n => n.rel === 'log.md'));
  const from = v.backlinksOf('Slow Light').map(n => n.title);
  assert.ok(from.includes('Hands Know First'));
});

test('voices are named in plain words', () => {
  const v = fixture();
  assert.equal(voiceOf(v, v.resolve('Hands Know First')).text, 'From your own experience, with Odile');
  assert.equal(voiceOf(v, v.resolve('Telling Weeds Apart')).text, 'From a teacher or tradition: Hildegard of Bingen');
  assert.equal(voiceOf(v, v.resolve('Session')).text, 'A session with Odile Marsh');
  assert.deepEqual(voiceOf(v, v.resolve('Odile')), { key: 'session', text: 'A potter you have sessions with' });
  assert.equal(voiceOf(v, v.resolve('Anselm Grey')).text, 'A teacher you learn from');
  assert.equal(voiceOf(v, v.resolve('Root Memory')).text, 'From a teacher or tradition: Anselm Grey; and from your sessions with Odile');
  assert.deepEqual(voiceOf(v, v.resolve('Only Odile')), { key: 'session', text: 'From your sessions with Odile' });
});

test("today's page is stable through the day and prefers unopened pages", () => {
  const v = fixture();
  const day = new Date('2026-12-04T09:00:00');
  const state = { opened: {}, read: {}, today: null };
  const first = todaysPage(v, state, day).note;
  state.opened[first.title] = day.getTime();
  assert.equal(todaysPage(v, state, new Date('2026-12-04T22:00:00')).note.title, first.title);
  const fresh = { opened: { 'Hands Know First': day.getTime(), 'Slow Light': day.getTime(), 'Root Memory': day.getTime(), 'Only Odile': day.getTime() }, read: {}, today: null };
  assert.equal(todaysPage(v, fresh, day).note.title, 'Telling Weeds Apart');
});

test('access codes match loosely in form, strictly in content', () => {
  const cfg = { code: 'abcd-ef23', secret: 'x' };
  assert.ok(codeMatches('ABCD EF23', cfg));
  assert.ok(codeMatches('abcdef23', cfg));
  assert.ok(!codeMatches('abcd-ef24', cfg));
  assert.ok(!codeMatches('', cfg));
  assert.equal(normalizeCode(' Ab-c '), 'abc');
});

test('the app never writes to the vault', () => {
  const src = fs.readdirSync(new URL('../src', import.meta.url)).map(f => fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
  const writes = [...src.matchAll(/fs\.(writeFileSync|renameSync|mkdirSync|appendFileSync|rmSync|unlinkSync|writeFile)\(([^)]*)/g)];
  for (const [, , args] of writes) assert.ok(!/VAULT/.test(args), `write touches the vault: ${args}`);
});

test('the librarian only talks to a model on this Mac', () => {
  assert.ok(askMod.isLoopback('http://127.0.0.1:11434'));
  assert.ok(askMod.isLoopback('http://localhost:11434'));
  assert.ok(askMod.isLoopback('http://[::1]:11434'));
  assert.ok(!askMod.isLoopback('http://192.168.1.20:11434'));
  assert.ok(!askMod.isLoopback('https://api.example.com'));
});

test('the librarian reads notes in sections and finds pages by their words', async () => {
  const v = fixture();
  const secs = askMod.sectionsOf(v.resolve('Hands Know First'));
  assert.ok(secs[0].text.startsWith('The hands know before the head does.'));
  assert.ok(!secs.some(s => s.text.includes('[!gap]')));
  assert.deepEqual(askMod.termsOf('Wat zegt Odile over het lichaam?'), ['zegt', 'odile', 'lichaam']);
  const found = await askMod.retrieve(v, 'How do I tell weeds apart?');
  assert.equal(found[0].note.title, 'Telling Weeds Apart');
});

test('the librarian keeps voices apart and links only real pages', () => {
  const v = fixture();
  const msgs = askMod.buildMessages(v, { question: 'What is this?', page: v.resolve('Root Memory'), sources: [{ note: v.resolve('Telling Weeds Apart'), sections: [{ heading: '', text: 'Telling weeds apart is a skill.' }] }], history: [] });
  assert.match(msgs[0].content, /\[\[Root Memory\]\] \(concept; voice: From a teacher or tradition: Anselm Grey; and from your sessions with Odile\)/);
  assert.match(msgs[0].content, /\[\[Telling Weeds Apart\]\]/);
  assert.equal(msgs.at(-1).content, 'What is this?');
  assert.deepEqual(askMod.linkedTitles(v, 'See [[Telling Weeds Apart]], [[Made Up]] and [[log]].'), ['Telling Weeds Apart']);
});
