import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-voices-'));
process.env.READING_ROOM_DATA = tmp;

const { parseNote, build } = await import('../src/vault.js');
const { loadSettings, bindSettings } = await import('../src/settings.js');
const { voiceOf } = await import('../src/library.js');

const BACKROOM = { folders: ['_templates'], files: ['log.md'] };
const note = (rel, text) => parseNote(rel, text, BACKROOM);

// A small vault of hand-made notes: a few people, a teacher, a coach, and notes that name them.
const NOTES = [
  note('Garden Map.md', '---\ntype: map\n---\n# Garden Map\n\n## Beds\n- [[Slow Mornings]]\n## Ventures\n- [[Seed Shop]]\n'),
  note('Kitchen Map.md', '---\ntype: map\n---\n# Kitchen Map\n\n## Bread\n- [[Seed Shop]]\n'),
  note('Slow Mornings.md', '---\ntype: reflection\nsources: [Ana, Seneca, own notes]\n---\nMornings.\n'),
  note('Seed Shop.md', '---\ntype: company\n---\nA shop.\n'),
  note('Bakery.md', '---\ntype: company\n---\nA bakery.\n'),
  note('Ana.md', '---\ntype: person\n---\nA friend.\n'),
  note('Seneca.md', '---\ntype: teacher\nrole: philosopher\n---\nStoic.\n'),
  note('Marit.md', '---\ntype: teacher\nrole: coach (monthly)\n---\nCoach.\n'),
  note('On Time.md', '---\ntype: idea\nsources: ["[[Seneca]]", Marit]\n---\nTime.\n'),
  note('On Rest.md', '---\ntype: idea\nsources: Marit\n---\nRest.\n'),
  note('On Letters.md', '---\ntype: idea\nsources: [Seneca, Epictetus, Marcus Aurelius, Montaigne]\n---\nLetters.\n'),
  note('Bare Idea.md', '---\ntype: idea\n---\nNothing named.\n'),
  note('March Session.md', '---\ntype: session\nmode: Reading\nspeaker: Marit (online)\n---\nTalk.\n'),
  note('Unnamed Session.md', '---\ntype: session\nmode: reading\n---\nTalk.\n'),
  note('Tagged.md', '---\ntype: reflection\ntags: [walk, rain]\n---\nRain.\n'),
  note('Year Note.md', '---\ntype: 2024\n---\nA year.\n'),
  note('Listed Type.md', '---\ntype: [reflection, idea]\n---\nTwo.\n'),
  note('Untyped.md', 'No frontmatter.\n'),
  note('log.md', '# log\n'),
];

function vaultWith(yamlText) {
  const dir = fs.mkdtempSync(path.join(tmp, 'v-'));
  if (yamlText != null) fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
  const { settings, problems } = loadSettings(dir);
  return bindSettings(build(NOTES), settings, problems);
}

const BOOKS = `
books:
  - { note: Garden Map, colour: "#335577" }
  - { note: Kitchen Map, colour: "#553377" }
`;
const SOURCES = `
sources:
  fields: [sources]
  speaker: speaker
  roleField: role
  practitionerRoles: coach|therapist
  skip: ^own
  voiceTypes: [teacher]
  personTypes: [person]
`;
const voice = (v, title) => voiceOf(v, v.resolve(title));

test('with no settings every note is "A note", working files are working files, books say so', () => {
  const v = vaultWith(BOOKS);
  assert.deepEqual(voice(v, 'Slow Mornings'), { key: 'map', text: 'A note' });
  assert.deepEqual(voice(v, 'Untyped'), { key: 'map', text: 'A note' });
  assert.deepEqual(voice(v, 'log'), { key: 'map', text: 'A working file' });
  assert.deepEqual(voice(v, 'Garden Map'), { key: 'map', text: 'One of the two books' });
  assert.deepEqual(v.settingsProblems, []);
});

test('the first rule that matches wins', () => {
  const v = vaultWith(`
voices:
  - when: { type: reflection }
    key: own
    text: From your own experience
  - when: { type: reflection }
    key: outside
    text: Never reached
  - key: craft
    text: Everything else
`);
  assert.deepEqual(voice(v, 'Slow Mornings'), { key: 'own', text: 'From your own experience' });
  assert.deepEqual(voice(v, 'Seed Shop'), { key: 'craft', text: 'Everything else' });
});

test('type can be a list; notes whose type is a number, a list or missing match no type', () => {
  const v = vaultWith(`
voices:
  - when: { type: [reflection, idea] }
    key: own
    text: Yours
  - when: { type: 2024 }
    key: question
    text: A year
`);
  assert.equal(voice(v, 'Slow Mornings').text, 'Yours');
  assert.equal(voice(v, 'On Time').text, 'Yours');
  assert.deepEqual(voice(v, 'Year Note'), { key: 'map', text: 'A note' });
  assert.deepEqual(voice(v, 'Listed Type'), { key: 'map', text: 'A note' });
  assert.deepEqual(voice(v, 'Untyped'), { key: 'map', text: 'A note' });
});

test('fields are matched by pattern, ignoring case; a list matches when any item does; a missing field never matches', () => {
  const v = vaultWith(`${SOURCES}
voices:
  - when: { type: session, mode: ^reading$ }
    key: session
    text: "A session with {speaker|someone unnamed}"
  - when: { tags: ^rain$ }
    key: own
    text: Rainy
  - when: { mode: "" }
    key: craft
    text: Has a mode
`);
  assert.deepEqual(voice(v, 'March Session'), { key: 'session', text: 'A session with Marit' });
  assert.equal(voice(v, 'Unnamed Session').text, 'A session with someone unnamed');
  assert.equal(voice(v, 'Tagged').text, 'Rainy');
  assert.equal(voice(v, 'Slow Mornings').text, 'A note');
});

test('placeholders name people, teachers, practitioners, the role, the title and the number of books', () => {
  const v = vaultWith(`${BOOKS}${SOURCES}
voices:
  - when: { type: reflection }
    key: own
    text: "From your own experience, with {people}"
  - when: { type: idea, has: [teachers, practitioners] }
    key: outside
    text: "From {teachers}; and from your sessions with {practitioners}"
  - when: { type: teacher }
    key: outside
    text: "{A role} you learn from, called {title}"
  - when: { type: map }
    key: map
    text: "One of the {bookCount} books"
  - when: { type: idea }
    key: outside
    text: "From {teachers}"
`);
  assert.equal(voice(v, 'Slow Mornings').text, 'From your own experience, with Ana');
  assert.equal(voice(v, 'On Time').text, 'From Seneca; and from your sessions with Marit');
  assert.equal(voice(v, 'Marit').text, 'A coach you learn from, called Marit');
  assert.equal(voice(v, 'Seneca').text, 'A philosopher you learn from, called Seneca');
  assert.equal(voice(v, 'Kitchen Map').text, 'One of the two books');
  assert.equal(voice(v, 'On Letters').text, 'From Seneca, Epictetus and Marcus Aurelius');
});

test('alternative texts are chosen by which placeholders have something in them', () => {
  const v = vaultWith(`${SOURCES}
voices:
  - when: { type: idea }
    key: outside
    text:
      teachers+practitioners: "Teachers {teachers}, practitioners {practitioners}"
      practitioners: "Practitioners {practitioners}"
      teachers: "Teachers {teachers}"
      none: "From a teacher or tradition"
`);
  assert.equal(voice(v, 'On Time').text, 'Teachers Seneca, practitioners Marit');
  assert.equal(voice(v, 'On Rest').text, 'Practitioners Marit');
  assert.equal(voice(v, 'On Letters').text, 'Teachers Seneca, Epictetus and Marcus Aurelius');
  assert.equal(voice(v, 'Bare Idea').text, 'From a teacher or tradition');
});

test('a rule whose texts all need something missing is passed over', () => {
  const v = vaultWith(`${SOURCES}
voices:
  - when: { type: idea }
    key: session
    text: { practitioners: "With {practitioners}" }
  - when: { type: idea }
    key: outside
    text: An idea
`);
  assert.deepEqual(voice(v, 'On Rest'), { key: 'session', text: 'With Marit' });
  assert.deepEqual(voice(v, 'Bare Idea'), { key: 'outside', text: 'An idea' });
});

test('practitioner: true matches voices whose role is a practitioner role', () => {
  const v = vaultWith(`${SOURCES}
voices:
  - when: { type: teacher, practitioner: true }
    key: session
    text: "{A role} you have sessions with"
  - when: { type: teacher }
    key: outside
    text: "{A role} you learn from"
`);
  assert.deepEqual(voice(v, 'Marit'), { key: 'session', text: 'A coach you have sessions with' });
  assert.deepEqual(voice(v, 'Seneca'), { key: 'outside', text: 'A philosopher you learn from' });
});

test('shelvedIn matches notes in a chapter of a book', () => {
  const v = vaultWith(`${BOOKS}
voices:
  - when: { type: company, shelvedIn: { book: ^garden, chapter: venture } }
    key: craft
    text: A venture you started
  - when: { type: company }
    key: craft
    text: A company in your working life
`);
  assert.equal(voice(v, 'Seed Shop').text, 'A venture you started');
  assert.equal(voice(v, 'Bakery').text, 'A company in your working life');
});

test('sources named in skip are left out; teachers are every named voice that is not a practitioner', () => {
  const v = vaultWith(`${SOURCES}
voices:
  - key: own
    text: { people+teachers: "{people} / {teachers}", none: nobody }
`);
  assert.equal(voice(v, 'Slow Mornings').text, 'Ana / Ana and Seneca');
});

test('mistakes in rules are reported by rule and the rule is left out; the rest still work', () => {
  const v = vaultWith(`${SOURCES}
voices:
  - when: { type: idea, mode: "(" }
    key: outside
    text: Broken pattern
  - when: { type: idea }
    key: purple
    text: Unknown colour
  - when: { type: idea }
    key: outside
    text: "From {teacher}"
  - when: { type: idea, shelvedIn: { book: "[" } }
    key: outside
    text: Broken shelf
  - when: { type: idea }
    key: outside
  - when: { type: idea, has: nobody }
    key: outside
    text: Nobody
  - just text
  - when: { type: idea }
    key: outside
    text: Works
`);
  assert.equal(voice(v, 'Bare Idea').text, 'Works');
  const p = v.settingsProblems;
  assert.equal(p.length, 7, p.join('\n'));
  assert.match(p[0], /^voices: rule 1 \(type: idea\): "mode" isn't a pattern I can read/);
  assert.match(p[1], /^voices: rule 2 \(type: idea\): "key" should be one of own, outside, session, question, craft, map/);
  assert.match(p[2], /^voices: rule 3 \(type: idea\): \{teacher\} isn't a placeholder/);
  assert.match(p[3], /^voices: rule 4 \(type: idea\): "shelvedIn" /);
  assert.match(p[4], /^voices: rule 5 \(type: idea\): needs a "text"/);
  assert.match(p[5], /^voices: rule 6 \(type: idea\): "has" /);
  assert.match(p[6], /^voices: rule 7: should have a "key" and a "text"/);
});

test('mistakes in sources are reported and the defaults kept', () => {
  const v = vaultWith(`
sources:
  practitionerRoles: "coach("
  voiceTypes: teacher
  colour: blue
`);
  const p = v.settingsProblems;
  assert.ok(p.some(x => /^sources: "practitionerRoles" isn't a pattern I can read/.test(x)), p.join('\n'));
  assert.ok(p.some(x => /^sources: "voiceTypes" should be a list/.test(x)), p.join('\n'));
  assert.ok(p.some(x => /^sources: "colour" isn't a setting here/.test(x)), p.join('\n'));
  assert.deepEqual(voice(v, 'Slow Mornings'), { key: 'map', text: 'A note' });
});

test('a list in a field condition matches any of its patterns; a map is reported', () => {
  const v = vaultWith(`${SOURCES}
voices:
  - when: { mode: [online, reading] }
    key: session
    text: A session
  - when: { mode: { a: 1 } }
    key: own
    text: Never
  - key: outside
    text: Other
`);
  assert.equal(voice(v, 'March Session').text, 'A session');
  assert.equal(voice(v, 'Unnamed Session').text, 'A session');
  assert.equal(voice(v, 'Bare Idea').text, 'Other');
  assert.ok(v.settingsProblems.some(p => /rule 2/.test(p) && /"mode"/.test(p) && /pattern or a list of patterns/.test(p)), v.settingsProblems.join('\n'));
});
