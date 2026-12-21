// The sample vault, "A year of slowing down", is the public demo and the worked
// example of a settings file. A running Reading Room on it must answer every
// route, and show what the settings promise: three books woven together, the
// teachers and the coach, questions at every stage, and the threads.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE = path.join(REPO, 'sample-vault');
const PORT = 4796;
const base = `http://127.0.0.1:${PORT}`;
const { crawl } = await import('../tools/snapshot/crawl.mjs');

let child, dataDir, output = '', routes;
const page = (route) => {
  const text = routes.get(route);
  assert.ok(text, `${route} was crawled`);
  return text.slice(text.indexOf('\n') + 1);
};
const fetchText = async (route) => (await fetch(base + route)).text();

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sample-data-'));
  child = spawn(process.execPath, [path.join(REPO, 'src/server.js')], {
    env: { ...process.env, READING_ROOM_VAULT: SAMPLE, READING_ROOM_DATA: dataDir, PORT: String(PORT), HOST: '127.0.0.1', NO_QR: '1', OLLAMA_HOST: 'http://127.0.0.1:9' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start:\n' + output)), 20000);
    child.stdout.on('data', (b) => { output += b; if (/Reading Room is open/.test(output)) { clearTimeout(t); resolve(); } });
    child.stderr.on('data', (b) => { output += b; });
    child.on('exit', (c) => { clearTimeout(t); reject(new Error(`server exited ${c}:\n${output}`)); });
  });
  routes = await crawl(base);
});

after(() => {
  child?.removeAllListeners('exit');
  child?.kill();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

test('the sample settings file has no problems', () => {
  assert.doesNotMatch(output, /reading-room\.yaml|couldn.t use/i);
  assert.doesNotMatch(page('/backroom'), /has something I couldn’t use/);
});

test('on this computer only (HOST=127.0.0.1), no tablet address or access code is printed', () => {
  assert.match(output, /On this computer:\s+http:\/\/localhost:4796/);
  assert.match(output, /Only this computer can reach it \(HOST=127\.0\.0\.1\)/);
  assert.doesNotMatch(output, /code=|Access code|On your/);
});

test('every crawled route answers', () => {
  assert.ok(routes.size > 300, `crawled ${routes.size} routes`);
  for (const [route, text] of routes) assert.equal(text.slice(0, text.indexOf('\n')), '200', route);
});

test('three books on the shelf', () => {
  const spines = [...page('/').matchAll(/<a class="spine" href="\/book\/([^"]+)"/g)].map(m => decodeURIComponent(m[1]));
  assert.deepEqual(spines, ['Ideas Map', 'Days Map', 'Making Map']);
});

test('the cloud has three books and many links between them', () => {
  const g = JSON.parse(page('/api/cloud'));
  assert.deepEqual(g.books.map(b => b.name), ['Ideas', 'Days', 'Making']);
  const cross = g.edges.filter(([a, b]) => g.nodes[a].b >= 0 && g.nodes[b].b >= 0 && g.nodes[a].b !== g.nodes[b].b);
  assert.ok(cross.length >= 15, `${cross.length} links cross between books`);
  assert.ok(g.threads.length >= 3);
});

test('the voices: five teachers and the coach', () => {
  const html = page('/voices');
  for (const name of ['Seneca', 'Marcus Aurelius', 'Epictetus', 'Thoreau', 'Montaigne', 'Ruth Hale']) {
    assert.match(html, new RegExp(`href="/voice/${encodeURIComponent(name)}"`), name);
  }
  const sessions = html.slice(html.indexOf('>Sessions<'), html.indexOf('>Teachers<'));
  assert.match(sessions, /Ruth Hale/);
  assert.match(page('/voice/Ruth%20Hale'), /A coach you see once a month/);
});

test('questions: open, partly settled, just planted and settled', async () => {
  const html = page('/questions');
  assert.match(html, /Still open/);
  assert.match(html, /<span class="tag">partly settled<\/span>/);
  assert.match(html, /Just planted/);
  // A settled question leaves the room, and its own page says so.
  assert.doesNotMatch(html, /Owing an Explanation vs Owing the Truth/);
  assert.match(await fetchText('/p/Owing%20an%20Explanation%20vs%20Owing%20the%20Truth'), /A question you once held, now settled/);
  // So does an answered question.
  assert.doesNotMatch(html, /Should I Go Back in the Spring/);
  assert.match(await fetchText('/p/Should%20I%20Go%20Back%20in%20the%20Spring'), /Something you were asking, now answered/);
});

test('the threads render, each with its pages in order', async () => {
  for (const [id, first] of [['learning-to-wait', 'Waiting Loses Today'], ['saying-no', 'Promotion Turned Down'], ['the-empty-afternoon', 'The Three O(’|&#39;|\')Clock Itch']]) {
    const res = await fetch(`${base}/path/${id}`);
    assert.equal(res.status, 200, id);
    assert.match(await res.text(), new RegExp(first), id);
  }
});

test('the history tells the year, from the log and the dates', () => {
  const html = page('/history');
  assert.match(html, /entries recorded in its log/);
  assert.match(html, /2025/);
});

test('the inspect tool describes a vault and what the settings make of it', async () => {
  const { execFileSync } = await import('node:child_process');
  const run = (dir) => execFileSync(process.execPath, [path.join(REPO, 'tools/inspect-vault.mjs'), dir], { encoding: 'utf8' });
  const sample = run(SAMPLE);
  assert.match(sample, /^- type: \d+ notes — concept \(\d+\), event \(\d+\), pattern/m);
  assert.match(sample, /No problems\./);
  assert.match(sample, /Books: Ideas \(\d+ chapters, \d+ pages\); Days \(.*\); Making/);
  assert.match(sample, /saying-no: (\d+) of \1 notes found/);
  const bare = run(path.join(REPO, 'test/fixtures/bare'));
  assert.match(bare, /Settings file: none yet/);
  assert.match(bare, /no note has frontmatter/);
  assert.match(bare, /Books: Garden \(\d+ chapters?, \d+ pages?\); Workshop/);
});

test('the inspect tool points out a field that could be the type, and one for status', async () => {
  const { execFileSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sample-kind-'));
  try {
    fs.writeFileSync(path.join(dir, 'Sunday.md'), '---\nkind: journal\n---\nSee [[Raised beds]] and [[Rest]].\n');
    const notes = { 'Rest.md': 'kind: question\nstate: open', 'Rush.md': 'kind: question\nstate: answered', 'Walden.md': 'kind: book-note\ncreated: 2025-02-01', 'Morning.md': 'kind: journal', 'Evening.md': 'kind: journal' };
    for (const [f, fm] of Object.entries(notes)) fs.writeFileSync(path.join(dir, f), `---\n${fm}\n---\nText.\n`);
    const out = execFileSync(process.execPath, [path.join(REPO, 'tools/inspect-vault.mjs'), dir], { encoding: 'utf8' });
    assert.match(out, /No note has a "type" field\. "kind" looks like it says what kind of note each is \(6 notes, 3 different values\)/);
    assert.match(out, /"state" holds words like open or answered/);
    assert.match(out, /fields: \{ type: kind, status: state \}/);
    assert.match(out, /Links to notes that don't exist yet: 1 — \[\[Raised beds\]\] \(from Sunday\)/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.ok(!fs.readdirSync(os.tmpdir()).some(d => d.startsWith('rr-inspect-') && fs.statSync(path.join(os.tmpdir(), d)).mtimeMs > Date.now() - 2000), 'the inspect tool cleans up after itself');
});
