import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-rooms-'));
process.env.READING_ROOM_DATA = tmp;

const { parseNote, build } = await import('../src/vault.js');
const { loadSettings, bindSettings } = await import('../src/settings.js');
const { voicesPage, voiceRoomPage, homePage, notePage } = await import('../src/pages.js');

const BACKROOM = { folders: ['_templates'], files: [] };
const note = (rel, text) => parseNote(rel, text, BACKROOM);
const NOTES = [
  note('Garden Map.md', '---\ntype: map\n---\n# Garden Map\n\n## Beds\n- [[Slow Mornings]]\n- [[On Time]]\n- [[On Letters]]\n'),
  note('Slow Mornings.md', '---\ntype: reflection\nsources: [own notes]\n---\nMornings.\n'),
  note('Seneca.md', '---\ntype: teacher\nrole: philosopher\n---\nStoic.\n'),
  note('Marit.md', '---\ntype: teacher\nrole: coach\n---\nCoach.\n'),
  note('On Time.md', '---\ntype: idea\nsources: [Seneca, Marit]\n---\nTime.\n'),
  note('On Letters.md', '---\ntype: quote\nsources: [Seneca]\n---\nLetters.\n'),
  note('Talk.md', '---\ntype: recording\nsources: [Seneca]\n---\nTalk.\n'),
];
const SOURCES = `
sources:
  fields: [sources]
  roleField: role
  practitionerRoles: coach
  skip: ^own
  voiceTypes: [teacher]
`;
const VOICES = `
voices:
  - when: { type: teacher, practitioner: true }
    key: session
    text: A coach
`;
function vaultWith(yamlText) {
  const dir = fs.mkdtempSync(path.join(tmp, 'v-'));
  if (yamlText != null) fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
  const { settings, problems } = loadSettings(dir);
  return bindSettings(build(NOTES), settings, problems);
}

test('with no rooms settings the page says "Voices" and lists everyone under one heading', () => {
  const v = vaultWith(SOURCES + VOICES);
  const html = voicesPage(v);
  assert.match(html, /<h1>Voices<\/h1>/);
  assert.match(html, /The people and sources named in your notes/);
  assert.match(html, /<h2 class="quiet">Everyone<\/h2>/);
  assert.ok(html.indexOf('Marit') > 0 && html.indexOf('Seneca') > 0);
  assert.doesNotMatch(html, /Trusted voices|sessions with/);
  assert.deepEqual(v.settingsProblems, []);
});

test('rooms settings name the section and group voices by colour family', () => {
  const v = vaultWith(`${SOURCES}${VOICES}
rooms:
  title: Mentors
  lede: Who taught you.
  groups:
    - { key: session, heading: Your coaches }
  otherHeading: Everyone else
  order: [quote, recording]
`);
  assert.deepEqual(v.settingsProblems, []);
  const html = voicesPage(v);
  assert.match(html, /<h1>Mentors<\/h1>/);
  assert.match(html, /<p class="lede">Who taught you\.<\/p>/);
  const coaches = html.indexOf('Your coaches'), rest = html.indexOf('Everyone else');
  assert.ok(coaches > 0 && rest > coaches);
  assert.ok(html.indexOf('Marit') > coaches && html.indexOf('Marit') < rest, 'the coach is in the first group');
  assert.ok(html.indexOf('Seneca') > rest, 'the teacher is under the other heading');
  assert.match(html, /<title>Mentors · Reading Room<\/title>/);

  const room = voiceRoomPage(v, 'Seneca');
  assert.match(room, /<p class="where"><a href="\/voices">Mentors<\/a><\/p>/);
  // order: quote before recording before the rest (ideas)
  const q = room.indexOf('On Letters'), r = room.indexOf('>Talk '), i = room.indexOf('On Time');
  assert.ok(q > 0 && q < r && r < i);
  assert.match(homePage(v, {}), /<h2 class="quiet">Mentors<\/h2>/);
  assert.match(notePage(v, {}, v.resolve('Seneca')), /Everything with Seneca/);
});

test('without voiceTypes there is no "Everything with" link on a note', () => {
  const v = vaultWith('sources:\n  fields: [sources]\n');
  assert.doesNotMatch(notePage(v, {}, v.resolve('Seneca')), /Everything with/);
});

test('bad rooms settings are reported and fall back', () => {
  const v = vaultWith(`rooms:
  title: ""
  groups:
    - { key: purple, heading: Nope }
    - { key: session }
    - { key: session, heading: Fine }
  order: nope
  colour: red
`);
  assert.equal(v.settingsProblems.length, 5, v.settingsProblems.join('\n'));
  assert.equal(v.settings.rooms.title, 'Voices');
  assert.deepEqual(v.settings.rooms.groups, [{ key: 'session', heading: 'Fine' }]);
  assert.deepEqual(v.settings.rooms.order, []);
});
