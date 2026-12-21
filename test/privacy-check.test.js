// The privacy check, on an invented vault and an invented folder to publish:
// it finds whole titles and names in any case, honours the allow list, respects
// word boundaries and says so through its exit code.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = path.join(REPO, 'tools/privacy-check.mjs');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-privacy-test-'));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

function write(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }
  return root;
}

const VAULT = write(path.join(scratch, 'vault'), {
  'reading-room.yaml': 'sources:\n  fields: [sources, author]\n  speaker: speaker\n',
  'notes/Quiet harbour.md': '---\nsources: ["[[Wendel Okafor]]", "Pim Rask (Letters)"]\n---\nA note.\n',
  'notes/Bluebell lane.md': '---\nauthor: Tamsin Greaves\nspeaker: Odile Brant\naliases: [The long lane]\n---\nAnother.\n',
  'notes/Lantern.md': 'A single word title.\n',
  'notes/2025-01-01.md': 'A daily note.\n',
  'notes/Ignored field.md': '---\nmood: Halvard Strom\n---\nNot a name field.\n',
  '.obsidian/Hidden thing.md': 'Not a note.\n',
});
const ALLOW = write(path.join(scratch, 'allow'), {
  'allow.txt': '# Common words\nlantern\n\nPim Rask  # a public figure, say\n',
  'empty.txt': '',
});
const allowFile = path.join(ALLOW, 'allow.txt');

function run(tree, extra = [], allow = allowFile) {
  const r = spawnSync(process.execPath, [TOOL, '--vault', VAULT, '--allow', allow, ...extra, tree], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('finds titles, aliases, names from the source fields and given names, in any case', () => {
  const tree = write(path.join(scratch, 'leaky'), {
    'README.md': 'Here is the QUIET HARBOUR again.\nAnd a mention of Odile Brant.\n',
    'src/a.js': '// by tamsin greaves\nconst x = "wendel okafor";\n',
    'docs/the-long-lane.md': 'nothing here\n',
    'docs/b.md': 'Written with Ilse Varga.\nThanks to Varga.\n',
  });
  const { code, out } = run(tree, ['--name', 'Ilse Varga']);
  assert.equal(code, 1, out);
  assert.match(out, /"quiet harbour" \(title\), 1 place:\n {2}README\.md:1/);
  assert.match(out, /"odile brant" \(name\)[^\n]*\n {2}README\.md:2/);
  assert.match(out, /"tamsin greaves" \(name\)[^\n]*\n {2}src\/a\.js:1/);
  assert.match(out, /"wendel okafor" \(name\)[^\n]*\n {2}src\/a\.js:2/);
  assert.match(out, /"the long lane" \(title\)[^\n]*\n {2}docs\/the-long-lane\.md \(file name\)/);
  assert.match(out, /"ilse varga" \(owner\)/);
  assert.match(out, /"varga" \(owner\), 2 places/);
  assert.match(out, /\n7 hits\./);
});

test('honours the allow list, skips number-only titles, hidden folders and other fields', () => {
  const tree = write(path.join(scratch, 'allowed'), {
    'a.md': 'A lantern, and Pim Rask, and the 2025-01-01 entry.\nHidden thing. Halvard Strom.\n',
  });
  const { code, out } = run(tree);
  assert.equal(code, 0, out);
  assert.match(out, /^No hits\. .*2 on the allow list; 1 without letters/);
});

test('matches whole titles only, at word boundaries', () => {
  const tree = write(path.join(scratch, 'bounded'), {
    'a.md': 'Bluebell lanes and quiet harbours.\nPre-quiet harbourside.\nlanternlight\n',
  });
  const { code, out } = run(tree, [], path.join(ALLOW, 'empty.txt'));
  assert.equal(code, 0, out);
});

test('a title broken over a line, or written with hyphens, still matches', () => {
  const tree = write(path.join(scratch, 'wrapped'), { 'a.md': 'the quiet\nharbour and bluebell-lane\n' });
  const { code, out } = run(tree);
  assert.equal(code, 1, out);
  assert.match(out, /"quiet harbour"/);
  assert.match(out, /"bluebell lane"/);
});

test('a wrong command exits 2', () => {
  assert.equal(spawnSync(process.execPath, [TOOL, path.join(scratch, 'allowed')]).status, 2);
  assert.equal(spawnSync(process.execPath, [TOOL, '--vault', path.join(scratch, 'nowhere'), path.join(scratch, 'allowed')]).status, 2);
});

test('a settings file that is not valid YAML is named as such', () => {
  const bad = write(path.join(scratch, 'bad'), { 'reading-room.yaml': 'sources: [unclosed\n' });
  const r = spawnSync(process.execPath, [TOOL, '--vault', VAULT, '--settings', path.join(bad, 'reading-room.yaml'), path.join(scratch, 'allowed')], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^Settings file isn't valid YAML: /);
});
