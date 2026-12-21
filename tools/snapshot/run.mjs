// node tools/snapshot/run.mjs record|check
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { BASELINE, startServer, systemPromptText, voicesJson } from './setup.mjs';
import { crawl } from './crawl.mjs';

const mode = process.argv[2];
if (!['record', 'check'].includes(mode)) { console.error('usage: run.mjs record|check'); process.exit(2); }
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');

const srv = await startServer(4790);
let routes;
try { routes = await crawl(srv.base); } finally { srv.stop(); }

// name -> content. Route entries are keyed "route:<url>"; the rest are fixed names.
const current = new Map();
for (const [route, body] of routes) current.set(`route:${route}`, body);
current.set('_system', await systemPromptText());
current.set('_voices', await voicesJson());
const fileOf = (name) => name === '_system' ? '_system.txt' : name === '_voices' ? '_voices.json' : `${sha(name)}.txt`;

if (mode === 'record') {
  fs.rmSync(BASELINE, { recursive: true, force: true });
  fs.mkdirSync(BASELINE, { recursive: true });
  const index = {};
  for (const [name, body] of current) {
    fs.writeFileSync(path.join(BASELINE, fileOf(name)), body);
    index[name] = fileOf(name);
  }
  fs.writeFileSync(path.join(BASELINE, '_index.json'), JSON.stringify(index, null, 1));
  console.log(`Recorded ${routes.size} routes + system prompt + voices (${current.size} entries) in ${BASELINE}`);
  process.exit(0);
}

const index = JSON.parse(fs.readFileSync(path.join(BASELINE, '_index.json'), 'utf8'));
let diffs = 0;

// Fields added on purpose since the baseline was recorded, removed before
// comparing (check only; the baseline is never re-recorded). Route entries are
// "<status>\n<body>". /api/cloud: each book gained `nebula`, internal data the
// cloud page reads from the books setting; what it looks like is guarded by
// snapshot:shots.
const NORMALISE = {
  'route:/api/cloud': (text) => {
    const nl = text.indexOf('\n');
    const data = JSON.parse(text.slice(nl + 1));
    for (const b of data.books || []) delete b.nebula;
    return text.slice(0, nl + 1) + JSON.stringify(data);
  },
};
const normalised = (name, text) => (NORMALISE[name] ? NORMALISE[name](text) : text);
const firstDiff = (a, b) => {
  const A = a.split('\n'), B = b.split('\n');
  let i = 0; while (i < A.length && i < B.length && A[i] === B[i]) i++;
  const ctx = (L) => L.slice(Math.max(0, i - 2), i + 3).map((l, k) => `    ${Math.max(0, i - 2) + k + 1}: ${l.slice(0, 200)}`).join('\n');
  return `  first difference at line ${i + 1}\n  baseline:\n${ctx(A)}\n  now:\n${ctx(B)}`;
};
for (const name of new Set([...Object.keys(index), ...current.keys()])) {
  if (!(name in index)) { diffs++; console.log(`\n${name}\n  only in the new run`); continue; }
  if (!current.has(name)) { diffs++; console.log(`\n${name}\n  only in the baseline`); continue; }
  const old = fs.readFileSync(path.join(BASELINE, index[name]), 'utf8');
  const now = normalised(name, current.get(name));
  if (normalised(name, old) !== now) { diffs++; console.log(`\n${name}\n${firstDiff(normalised(name, old), now)}`); }
}
console.log(`\n${diffs} differences (${current.size} entries compared)`);
process.exit(diffs ? 1 : 0);
