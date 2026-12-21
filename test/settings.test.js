import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-settings-'));
process.env.READING_ROOM_DATA = tmp;

const { loadSettings, DEFAULTS, VALIDATORS } = await import('../src/settings.js');

function vaultWith(yamlText) {
  const dir = fs.mkdtempSync(path.join(tmp, 'vault-'));
  if (yamlText !== null) fs.writeFileSync(path.join(dir, 'reading-room.yaml'), yamlText);
  return dir;
}

test('missing file gives the defaults and no problems', () => {
  const { settings, problems } = loadSettings(vaultWith(null));
  assert.deepEqual(settings, DEFAULTS);
  assert.deepEqual(problems, []);
});

test('an empty or comment-only file is fine', () => {
  const { settings, problems } = loadSettings(vaultWith('# just a note\n'));
  assert.deepEqual(settings, DEFAULTS);
  assert.deepEqual(problems, []);
});

test('a valid file is merged over the defaults', () => {
  VALIDATORS.testKey = (v) => { if (typeof v !== 'string') throw new Error('should be text'); return v; };
  try {
    const { settings, problems } = loadSettings(vaultWith('testKey: hello\n'));
    assert.equal(settings.testKey, 'hello');
    assert.deepEqual(problems, []);
  } finally { delete VALIDATORS.testKey; }
});

test('a YAML syntax error gives the defaults and one problem naming the line', () => {
  const { settings, problems } = loadSettings(vaultWith('ok: 1\nbad: [unclosed\n'));
  assert.deepEqual(settings, DEFAULTS);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /line \d+/);
});

test('a wrong shape makes that key fall back, naming the key', () => {
  VALIDATORS.testList = (v) => { if (!Array.isArray(v)) throw new Error('should be a list'); return v; };
  DEFAULTS.testList = ['fallback'];
  try {
    const { settings, problems } = loadSettings(vaultWith('testList: "x"\n'));
    assert.deepEqual(settings.testList, ['fallback']);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /testList/);
    assert.match(problems[0], /should be a list/);
  } finally { delete VALIDATORS.testList; delete DEFAULTS.testList; }
});

test('an unknown key is kept out and reported', () => {
  const { settings, problems } = loadSettings(vaultWith('foo: 1\n'));
  assert.equal('foo' in settings, false);
  assert.deepEqual(problems, ['unknown setting: foo']);
});

test('a file that is not a mapping is reported', () => {
  const { settings, problems } = loadSettings(vaultWith('- a\n- b\n'));
  assert.deepEqual(settings, DEFAULTS);
  assert.equal(problems.length, 1);
});

test('the vault snapshot carries settings and reloads when the file changes', async () => {
  const dir = vaultWith(null);
  fs.writeFileSync(path.join(dir, 'A.md'), '# A\n\nHello there, this is a note.\n');
  const r = spawnVault(dir);
  assert.equal(r.first.problems, 0);
  assert.equal(r.second.problems, 1);
  assert.equal(r.third.problems, 0);
});

import { spawnSync } from 'node:child_process';
function spawnVault(dir) {
  // A fresh process so the module-level cache and the 1s memo start clean.
  const script = `
    import fs from 'node:fs'; import path from 'node:path';
    const { vault } = await import(${JSON.stringify(path.resolve('src/vault.js'))});
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const f = path.join(process.env.READING_ROOM_VAULT, 'reading-room.yaml');
    const out = {};
    out.first = { problems: vault().settingsProblems.length };
    await wait(1100); fs.writeFileSync(f, 'foo: 1\\n');
    out.second = { problems: vault().settingsProblems.length };
    await wait(1100); fs.rmSync(f);
    out.third = { problems: vault().settingsProblems.length };
    console.log(JSON.stringify(out));`;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, READING_ROOM_VAULT: dir, READING_ROOM_DATA: tmp }, encoding: 'utf8',
  });
  if (res.status !== 0) throw new Error(res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

test('the back room mentions problems only when there are some', async () => {
  const { build } = await import('../src/vault.js');
  const { backroomPage } = await import('../src/pages.js');
  const v = build([]);
  v.settingsProblems = [];
  assert.doesNotMatch(backroomPage(v), /reading-room\.yaml/);
  v.settingsProblems = ['unknown setting: foo'];
  const html = backroomPage(v);
  assert.match(html, /Your reading-room\.yaml has something I couldn’t use/);
  assert.match(html, /unknown setting: foo/);
});

test('inherited object names are unknown settings', () => {
  for (const key of ['constructor', 'toString', '__proto__']) {
    const { problems } = loadSettings(vaultWith(`${key}: 1\n`));
    assert.deepEqual(problems, [`unknown setting: ${key}`]);
  }
});

// ---------- the back room and the words ----------

const { isBackroom, parseNote } = await import('../src/vault.js');
const { defaultWords, wordsOf } = await import('../src/settings.js');
const { resolveVault, expandHome } = await import('../src/paths.js');

test('back room defaults: template folders, no files', () => {
  const { settings } = loadSettings(vaultWith(null));
  assert.deepEqual({ ...settings.backroom, lede: undefined }, { folders: ['templates', '_templates', 'Templates'], files: [], lede: undefined });
  assert.equal(isBackroom('Templates/Daily.md', settings.backroom), true);
  assert.equal(isBackroom('projects/x.md', settings.backroom), false);
  assert.equal(isBackroom('README.md', settings.backroom), false);
});

test('back room comes from the settings file', () => {
  const { settings, problems } = loadSettings(vaultWith('backroom:\n  folders: [.meta, projects/]\n  files: [log.md]\n'));
  assert.deepEqual(problems, []);
  const b = settings.backroom;
  assert.equal(isBackroom('.meta/a.md', b), true);
  assert.equal(isBackroom('projects/deep/x.md', b), true);
  assert.equal(isBackroom('projectsX/x.md', b), false);
  assert.equal(isBackroom('log.md', b), true);
  assert.equal(isBackroom('sub/log.md', b), false);
  assert.equal(isBackroom('templates/a.md', b), false); // listing folders replaces the defaults
  assert.equal(parseNote('.meta/a.md', '# A\n\nText.\n', b).backroom, true);
  assert.equal(parseNote('Other/a.md', '# A\n\nText.\n', b).backroom, false);
});

test('a bad back room entry is reported and the rest kept', () => {
  const { settings, problems } = loadSettings(vaultWith('backroom:\n  folders: [ok, 3]\n  files: nope\n  extra: 1\n'));
  assert.deepEqual(settings.backroom.folders, ['ok']);
  assert.deepEqual(settings.backroom.files, []);
  assert.equal(problems.length, 3);
});

test('words default by platform and the tablet is a device', () => {
  assert.deepEqual(defaultWords('darwin'), { computer: 'Mac', tablet: 'device' });
  assert.deepEqual(defaultWords('linux'), { computer: 'computer', tablet: 'device' });
  assert.deepEqual(defaultWords('win32'), { computer: 'computer', tablet: 'device' });
});

test('words come from the settings file, keeping the other default', () => {
  const { settings, problems } = loadSettings(vaultWith('words:\n  tablet: iPad\n'));
  assert.deepEqual(problems, []);
  assert.equal(settings.words.tablet, 'iPad');
  assert.equal(settings.words.computer, defaultWords().computer);
  assert.equal(wordsOf({ settings }).tablet, 'iPad');
  assert.equal(wordsOf(null).tablet, 'device');
  const bad = loadSettings(vaultWith('words:\n  tablet: 4\n  phone: x\n'));
  assert.equal(bad.settings.words.tablet, 'device');
  assert.equal(bad.problems.length, 2);
});

test('the vault path: env, then config.json, with ~ expanded', () => {
  const data = fs.mkdtempSync(path.join(tmp, 'data-'));
  const home = fs.mkdtempSync(path.join(tmp, 'home-'));
  fs.mkdirSync(path.join(home, 'notes'));
  const none = resolveVault({ env: {}, dataDir: data, home });
  assert.equal(none.path, null);
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ code: 'abcd-efgh', vault: '~/notes' }));
  assert.equal(resolveVault({ env: {}, dataDir: data, home }).path, path.join(home, 'notes'));
  const other = fs.mkdtempSync(path.join(tmp, 'other-'));
  assert.equal(resolveVault({ env: { READING_ROOM_VAULT: other }, dataDir: data, home }).path, other);
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ vault: '~/gone' }));
  assert.equal(resolveVault({ env: {}, dataDir: data, home }).missing, true);
  assert.equal(expandHome('~/x', '/h'), path.join('/h', 'x'));
});

test('a config.json with only a vault still gets its access code, and keeps the vault', async () => {
  const data = fs.mkdtempSync(path.join(tmp, 'data-'));
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ vault: '~/notes' }));
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { loadConfig } = await import(${JSON.stringify(path.resolve('src/auth.js'))});
    const a = loadConfig(); const b = loadConfig();
    console.log(JSON.stringify({ a, same: a.code === b.code }));`],
    { env: { ...process.env, READING_ROOM_DATA: data }, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.match(out.a.code, /^[a-z0-9]{4}-[a-z0-9]{4}$/);
  assert.equal(out.same, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')).vault, '~/notes');
});

test('the server stops calmly when no vault is named', () => {
  const data = fs.mkdtempSync(path.join(tmp, 'data-'));
  const env = { ...process.env, READING_ROOM_DATA: data, PORT: '4793' };
  delete env.READING_ROOM_VAULT;
  const res = spawnSync(process.execPath, [path.resolve('src/server.js')], { env, encoding: 'utf8', timeout: 8000 });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /READING_ROOM_VAULT/);
  assert.match(res.stderr, /config\.json/);
});

test('page and librarian copy use the words', async () => {
  const { build } = await import('../src/vault.js');
  const pages = await import('../src/pages.js');
  const ask = await import('../src/ask.js');
  const plain = build([]);
  assert.match(pages.gatePage(false, plain), /printed in the (Mac|computer)’s terminal/);
  assert.match(pages.notFoundPage('x', plain), /Follow the device/);
  assert.match(ask.systemPrompt(plain), /read on their device\. You are a small language model running on their own (Mac|computer)\./);
  const mine = build([]);
  mine.settings = { words: { computer: 'Mac', tablet: 'iPad' } };
  assert.match(pages.notFoundPage('x', mine), /Follow the iPad/);
  assert.match(pages.gatePage(true, mine), /terminal on the Mac and try again/);
  assert.match(ask.systemPrompt(mine), /read on their iPad\. You are a small language model running on their own Mac\./);
});

test('the page script stays valid whatever the computer word is', async () => {
  const { fillScript } = await import('../src/settings.js');
  const src = fs.readFileSync(path.resolve('public/app.js'), 'utf8');
  assert.match(src, /__COMPUTER__/);
  for (const word of ["Mac's", 'a$&b', 'x$1$$y', 'back\\slash', 'line\nbreak', 'Mac']) {
    const out = fillScript(src, word);
    assert.doesNotMatch(out, /__COMPUTER__/);
    assert.doesNotThrow(() => new Function(out), word);
    const line = out.split('\n').find(l => /couldn’t reach the librarian/.test(l));
    const lit = line.match(/turn\.error = ('(?:[^'\\]|\\.)*')/)[1];
    assert.equal(new Function(`return ${lit}`)(), `Reading Room couldn’t reach the librarian. Is the ${word} awake?`);
  }
});

test('a log heading pattern needs two groups: the date and the title', () => {
  const one = loadSettings(vaultWith("history:\n  log:\n    file: log.md\n    heading: '^## (\\d{4}-\\d{2}-\\d{2}) .+$'\n"));
  assert.equal(one.settings.history.log, null);
  assert.deepEqual(one.problems, ['history: log: "heading" needs two groups in brackets: the date, then the title']);
  const two = loadSettings(vaultWith("history:\n  log:\n    file: log.md\n    heading: '^## (\\d{4}-\\d{2}-\\d{2}) (.+)$'\n"));
  assert.deepEqual(two.problems, []);
  assert.equal(two.settings.history.log.heading, '^## (\\d{4}-\\d{2}-\\d{2}) (.+)$');
});
