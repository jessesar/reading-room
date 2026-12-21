// Checks a folder you are about to publish for anything from your own vault:
// every note title (and alias), every name in the frontmatter fields that name
// sources and speakers, and your own name, email and user name.
//
//   node tools/privacy-check.mjs --vault /path/to/your/vault <folder to publish>
//
// Options:
//   --settings <file>  the settings file that says which fields name sources
//                      (default: reading-room.yaml in the vault)
//   --allow <file>     your own private allow list, one term per line, # for
//                      comments (as many as you like). tools/privacy-allow.txt,
//                      the public one, is always read as well.
//   --name <name>      another name to look for (as many as you like)
//
// A title matches only as a whole, in any case, with a word boundary on each
// side; spaces in a title also match hyphens, underscores and %20. File and folder
// names in the tree are checked as well as what the files say.
//
// Read-only. Hits print only to this terminal. Exit code: 0 for no hits, 1 for
// hits, 2 when the command itself is wrong.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ALLOW = path.join(HERE, 'privacy-allow.txt');
const SKIP_DIRS = new Set(['.git', 'node_modules']);

// Lower case, with every run of spaces, hyphens, underscores and %20 made one space.
export const normalise = (s) => String(s).toLowerCase().replace(/(?:%20|[\s_-])+/g, ' ').trim();

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function termPattern(term) {
  const body = normalise(term).split(' ').map(escape).join('(?:%20|[\\s_-])+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu');
}

export function readAllow(files) {
  const allow = new Set();
  for (const f of files) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const t = line.replace(/#.*$/, '').trim();
      if (t) allow.add(normalise(t));
    }
  }
  return allow;
}

function walk(dir, { skipDot = false } = {}, rel = '', out = []) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name) || (skipDot && e.name.startsWith('.'))) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(dir, { skipDot }, r, out);
    else if (e.isFile()) out.push(r);
  }
  return out;
}

const listOf = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);

function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(text);
  if (!m) return {};
  try { return YAML.parse(m[1]) || {}; } catch { return {}; }
}

// A name as a field holds it: "[[Name]]", "[[Name|shown]]", "Name (Letters)".
function namesIn(value) {
  const out = [];
  for (const v of listOf(value)) {
    if (typeof v !== 'string') continue;
    const s = v.replace(/^\s*\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]\s*$/, '$1').trim();
    if (!s) continue;
    out.push(s);
    const bare = s.replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (bare && bare !== s) out.push(bare);
  }
  return out;
}

// Every title, alias and source or speaker name in the vault.
export function vaultTerms(vaultDir, settingsFile) {
  let fields = ['sources'];
  let speaker = null;
  if (settingsFile && fs.existsSync(settingsFile)) {
    let s;
    try { s = YAML.parse(fs.readFileSync(settingsFile, 'utf8')) || {}; } catch (e) {
      throw new Error(`Settings file isn't valid YAML: ${settingsFile}: ${e.message.split('\n')[0]}`);
    }
    if (s.sources?.fields) fields = listOf(s.sources.fields);
    if (s.sources?.speaker) speaker = s.sources.speaker;
  }
  const nameFields = [...fields, ...(speaker ? [speaker] : [])];
  const terms = new Map(); // normalised term -> kind
  const add = (t, kind) => { const n = normalise(t); if (n && !terms.has(n)) terms.set(n, kind); };
  for (const rel of walk(vaultDir, { skipDot: true })) {
    if (!rel.endsWith('.md')) continue;
    add(path.basename(rel, '.md'), 'title');
    const fm = frontmatter(fs.readFileSync(path.join(vaultDir, rel), 'utf8'));
    for (const a of namesIn(fm.aliases)) add(a, 'title');
    for (const f of nameFields) for (const n of namesIn(fm[f])) add(n, 'name');
  }
  return terms;
}

// The owner's name (and the rest of it after the first word), email and user name.
export function ownerTerms(extra = []) {
  const terms = new Map();
  const add = (t) => { const n = normalise(t || ''); if (n) terms.set(n, 'owner'); };
  const git = (k) => { try { return execFileSync('git', ['config', k], { encoding: 'utf8' }).trim(); } catch { return ''; } };
  for (const name of [git('user.name'), ...extra]) {
    add(name);
    const words = normalise(name || '').split(' ');
    if (words.length > 1) add(words.slice(1).join(' '));
  }
  add(git('user.email'));
  try { add(os.userInfo().username); } catch {}
  return terms;
}

function isBinary(buf) {
  return buf.subarray(0, 8000).includes(0);
}

// Returns [{ term, kind, places: ['file:line' | 'file (name)'] }] for terms not allowed.
export function findHits(treeDir, terms, allow) {
  const files = walk(treeDir);
  const check = [...terms].filter(([t]) => !allow.has(t));
  const hits = new Map();
  const hit = (term, kind, place) => {
    if (!hits.has(term)) hits.set(term, { term, kind, places: [] });
    hits.get(term).places.push(place);
  };
  const docs = [];
  for (const rel of files) {
    const buf = fs.readFileSync(path.join(treeDir, rel));
    docs.push({ rel, relNorm: normalise(rel), text: isBinary(buf) ? '' : buf.toString('utf8') });
  }
  for (const d of docs) d.norm = normalise(d.text);
  for (const [term, kind] of check) {
    let re = null;
    for (const d of docs) {
      const inName = d.relNorm.includes(term);
      const inText = d.norm.includes(term);
      if (!inName && !inText) continue;
      re ||= termPattern(term);
      re.lastIndex = 0;
      if (inName && re.test(d.rel)) hit(term, kind, `${d.rel} (file name)`);
      if (!inText) continue;
      re.lastIndex = 0;
      for (const m of d.text.matchAll(re)) {
        const line = d.text.slice(0, m.index).split('\n').length;
        hit(term, kind, `${d.rel}:${line}`);
      }
    }
  }
  return { hits: [...hits.values()], files: files.length, checked: check.length, allowed: terms.size - check.length };
}

function main(argv) {
  const opts = { vault: null, settings: null, allow: [], names: [], tree: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { const v = argv[++i]; if (v == null) throw new Error(`${a} needs a value.`); return v; };
    if (a === '--vault') opts.vault = next();
    else if (a === '--settings') opts.settings = next();
    else if (a === '--allow') opts.allow.push(next());
    else if (a === '--name') opts.names.push(next());
    else if (a === '-h' || a === '--help') return usage(0);
    else if (a.startsWith('--')) throw new Error(`I don't know the option ${a}.`);
    else if (!opts.tree) opts.tree = a;
    else throw new Error('Give one folder to check.');
  }
  if (!opts.vault || !opts.tree) return usage(2);
  const home = (p) => path.resolve(p.replace(/^~(?=$|\/)/, os.homedir()));
  const vault = home(opts.vault), tree = home(opts.tree);
  for (const [what, dir] of [['vault', vault], ['folder to check', tree]]) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`No ${what} at ${dir}.`);
  }
  const settings = opts.settings ? home(opts.settings) : path.join(vault, 'reading-room.yaml');
  if (opts.settings && !fs.existsSync(settings)) throw new Error(`No settings file at ${settings}.`);
  const allowFiles = [DEFAULT_ALLOW, ...opts.allow.map(home)];
  for (const f of allowFiles) if (!fs.existsSync(f)) throw new Error(`No allow list at ${f}.`);

  const terms = vaultTerms(vault, settings);
  for (const [t, k] of ownerTerms(opts.names)) terms.set(t, k);
  // Titles with no letters at all (dates, numbers) say nothing about you: counted, not checked.
  let numeric = 0;
  for (const t of [...terms.keys()]) if (!/\p{L}/u.test(t)) { terms.delete(t); numeric++; }

  const { hits, files, checked, allowed } = findHits(tree, terms, readAllow(allowFiles));
  const tail = `${checked} titles and names checked against ${files} files; ${allowed} on the allow list; ${numeric} without letters (dates, numbers) not checked.`;
  if (!hits.length) {
    console.log(`No hits. ${tail}`);
    return 0;
  }
  hits.sort((a, b) => a.term.localeCompare(b.term));
  for (const h of hits) {
    console.log(`"${h.term}" (${h.kind}), ${h.places.length} place${h.places.length === 1 ? '' : 's'}:`);
    for (const p of h.places.slice(0, 10)) console.log(`  ${p}`);
    if (h.places.length > 10) console.log(`  … and ${h.places.length - 10} more`);
  }
  console.log(`\n${hits.length} hit${hits.length === 1 ? '' : 's'}. ${tail}`);
  console.log('Change or remove each one, or, if it is a public name or a common word, add it to your private allow list (--allow).');
  return 1;
}

function usage(code) {
  (code ? console.error : console.log)('Usage: node tools/privacy-check.mjs --vault <your vault> [--settings <file>] [--allow <your allow list>]... [--name <name>]... <folder to check>');
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
