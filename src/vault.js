// Reads the vault live. Never writes to it.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { loadSettings, bindSettings, inBackroom, SETTINGS_FILE } from './settings.js';
import { resolveVault } from './paths.js';

// null when no vault is named: the server explains how to name one and stops.
export const VAULT = resolveVault().path;

// Never shown at all.
const SKIP_DIRS = new Set(['.git', '.obsidian', '.claude', '.trash', 'node_modules']);
// Working files (the settings' back room) are kept out of the library and
// listed in the back room.
export const isBackroom = inBackroom;

function walk(dir, rel = '', out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const ent of entries) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) walk(path.join(dir, ent.name), r, out);
    else if (ent.isFile() && ent.name.endsWith('.md')) out.push(r);
  }
  return out;
}

// ---------- parsing ----------

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export function splitFrontmatter(text) {
  const m = text.match(FM_RE);
  if (!m) return { fm: {}, body: text };
  let fm = {};
  try {
    fm = YAML.parse(m[1]) || {};
    if (typeof fm !== 'object' || Array.isArray(fm)) fm = {};
  } catch {
    // Tolerate odd YAML: read simple `key: value` lines.
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
      if (kv) fm[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
    }
  }
  return { fm, body: text.slice(m[0].length) };
}

export function stripComments(s) {
  return s.replace(/<!--[\s\S]*?-->/g, '');
}

// Parses the inside of [[...]] into target, heading and alias.
export function parseWikilink(inner) {
  const s = inner.replace(/\\\|/g, '|');
  const bar = s.indexOf('|');
  const ref = bar >= 0 ? s.slice(0, bar) : s;
  const alias = bar >= 0 ? s.slice(bar + 1).trim() : null;
  const hash = ref.indexOf('#');
  let target = (hash >= 0 ? ref.slice(0, hash) : ref).trim();
  const heading = hash >= 0 ? ref.slice(hash + 1).replace(/^\^/, '').trim() : null;
  target = target.split('/').pop().replace(/\.md$/i, '');
  return { target, heading, alias };
}

const WIKILINK_RE = /!?\[\[([^\]\n]+?)\]\]/g;

export function extractLinks(body) {
  const out = [];
  for (const m of body.matchAll(WIKILINK_RE)) {
    const { target } = parseWikilink(m[1]);
    if (target) out.push(target);
  }
  return out;
}

// Markdown to plain text, for subtitles and search.
export function plain(s) {
  return s
    .replace(WIKILINK_RE, (_, inner) => {
      const { target, heading, alias } = parseWikilink(inner);
      return alias || (heading ? `${target} › ${heading}` : target);
    })
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

const ABBREV = /(?:\b(?:e\.g|i\.e|etc|vs|cf|St|Dr|Mr|Mrs|Ms|ca|approx|incl|no|p|pp|ch)\.|\b[A-Z]\.)$/;

export function firstSentenceOf(text) {
  const t = text.trim();
  const re = /[.!?…]["'’”)]*(?=\s|$)/g;
  let m;
  while ((m = re.exec(t))) {
    const end = m.index + m[0].length;
    const head = t.slice(0, end);
    if (ABBREV.test(t.slice(0, m.index + 1))) continue;
    if (head.length < 30 && t.length > end + 1) continue;
    return clip(head, 220);
  }
  return clip(t, 220);
}

function clip(s, n) {
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:—–-]\s*$/, '') + '…';
}

// The first real prose of a note: skips headings, callouts, tables, rules
// and provenance lines. Returns plain text, first sentence only.
export function subtitleOf(body) {
  const lines = body.split(/\r?\n/);
  let para = [];
  let inFence = false;
  const flush = () => {
    const text = para.join(' ').trim();
    para = [];
    return text;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; if (para.length) break; continue; }
    if (inFence) continue;
    const isBreak = !line.trim() || /^\s*#/.test(line) || /^\s*>/.test(line) || /^\s*\|/.test(line) ||
      /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line);
    if (isBreak) {
      if (para.length) {
        const text = flush();
        if (accept(text)) return firstSentenceOf(plain(text));
      }
      continue;
    }
    const item = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      if (para.length) {
        const text = flush();
        if (accept(text)) return firstSentenceOf(plain(text));
      }
      if (accept(item[1])) return firstSentenceOf(plain(item[1]));
      continue;
    }
    para.push(line.trim());
  }
  if (para.length) {
    const text = flush();
    if (accept(text)) return firstSentenceOf(plain(text));
  }
  return '';
}

function accept(text) {
  if (!text) return false;
  if (/^[_*]\s*provenance/i.test(text)) return false;
  return plain(text).length > 0;
}

export function parseNote(rel, raw, backroom) {
  const { fm, body: rawBody } = splitFrontmatter(raw);
  let body = stripComments(rawBody);
  const title = path.basename(rel, '.md');
  let heading = null;
  const h1 = body.match(/^\s*#[ \t]+(.+?)[ \t#]*(?:\r?\n|$)/);
  if (h1) {
    heading = h1[1];
    body = body.slice(h1[0].length);
  }
  return {
    rel,
    title,
    heading: heading || title,
    fm,
    type: typeof fm.type === 'string' ? fm.type : null,
    body,
    links: extractLinks(body),
    subtitle: subtitleOf(body),
    text: plain(body).toLowerCase(),
    backroom: isBackroom(rel, backroom),
  };
}

// ---------- the live vault ----------

const cache = new Map(); // rel -> { mtimeMs, size, note }
let snapshot = null;
let snapshotAt = 0;
let settingsKey = null; // mtime:size of reading-room.yaml, or 'none'
let loaded = { settings: null, problems: [] };
let reportNext = false; // print the problems once the snapshot (and so the notes) exist

function settingsStamp() {
  try {
    const st = fs.statSync(path.join(VAULT, SETTINGS_FILE));
    return `${st.mtimeMs}:${st.size}`;
  } catch { return 'none'; }
}

// Re-reads changed files. Cheap enough to run on every request; memoised for
// one second so one page load doesn't walk the vault several times.
export function vault() {
  const now = Date.now();
  if (snapshot && now - snapshotAt < 1000) return snapshot;
  const rels = walk(VAULT);
  const seen = new Set();
  let changed = !snapshot;
  const stamp = settingsStamp();
  if (stamp !== settingsKey) {
    loaded = loadSettings(VAULT);
    settingsKey = stamp;
    cache.clear(); // which notes are back-room ones depends on the settings
    reportNext = true;
    changed = true;
  }
  for (const rel of rels) {
    seen.add(rel);
    let st;
    try { st = fs.statSync(path.join(VAULT, rel)); } catch { continue; }
    const hit = cache.get(rel);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) continue;
    let raw;
    try { raw = fs.readFileSync(path.join(VAULT, rel), 'utf8'); } catch { continue; }
    const parsed = parseNote(rel, raw, loaded.settings.backroom);
    parsed.mtime = st.mtimeMs;
    parsed.birthtime = st.birthtimeMs || st.mtimeMs;
    cache.set(rel, { mtimeMs: st.mtimeMs, size: st.size, note: parsed });
    changed = true;
  }
  for (const rel of [...cache.keys()]) {
    if (!seen.has(rel)) { cache.delete(rel); changed = true; }
  }
  if (changed) {
    snapshot = build([...cache.values()].map(c => c.note));
    bindSettings(snapshot, loaded.settings, loaded.problems, VAULT);
    if (reportNext) { reportNext = false; reportProblems(snapshot.settingsProblems); }
  }
  snapshotAt = now;
  return snapshot;
}

// Printed once per change of the settings file, not on every snapshot.
function reportProblems(problems) {
  if (!problems.length) return;
  console.log(`\n  Your ${SETTINGS_FILE} has something I couldn't use:`);
  for (const p of problems) console.log(`    - ${p}`);
  console.log('');
}

export function build(notes) {
  notes.sort((a, b) => a.rel.localeCompare(b.rel));
  const byTitle = new Map();
  const byLower = new Map();
  for (const n of notes) {
    // A library note wins a title clash with a working file.
    const prev = byTitle.get(n.title);
    if (!prev || (prev.backroom && !n.backroom)) byTitle.set(n.title, n);
    const lower = n.title.toLowerCase();
    const prevL = byLower.get(lower);
    if (!prevL || (prevL.backroom && !n.backroom)) byLower.set(lower, n);
  }
  const resolve = (target) => {
    if (!target) return null;
    const t = target.split('/').pop().replace(/\.md$/i, '').trim();
    return byTitle.get(t) || byLower.get(t.toLowerCase()) || null;
  };
  const backlinks = new Map(); // title -> [note]
  for (const n of notes) {
    const seen = new Set();
    for (const target of n.links) {
      const to = resolve(target);
      if (!to || to === n || seen.has(to.title)) continue;
      seen.add(to.title);
      if (!backlinks.has(to.title)) backlinks.set(to.title, []);
      backlinks.get(to.title).push(n);
    }
  }
  return {
    notes,
    library: notes.filter(n => !n.backroom),
    backroom: notes.filter(n => n.backroom),
    resolve,
    backlinksOf: (title) => backlinks.get(title) || [],
  };
}
