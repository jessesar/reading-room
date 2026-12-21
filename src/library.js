// The library's shape: books (maps), chapters, reading paths, voices,
// today's page. Also the app's own state, kept outside the vault.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { extractLinks, VAULT } from './vault.js';
import { DATA } from './paths.js';
import { booksOf, bookId, isBook, isPage, fieldsOf, questionsOf, todayOf, neighbourHeadings, historyOf, threadsOf } from './settings.js';
import { voiceOf, sourcesOf, rawSources } from './voices.js';

export { DATA };

// ---------- books ----------

// A map's ## and ### sections are chapters; the notes it links, in order,
// are the pages. A ## with ### children keeps its own direct links as a
// chapter of the same name.
// A book by its id: a map note's title, or a folder's name.
export function bookOf(v, title) {
  const map = v.resolve(title);
  if (!map || !isBook(v, map.title)) return folderBookOf(v, title);
  const chapters = [];
  let part = null;
  let current = null;
  const intro = [];
  for (const line of map.body.split(/\r?\n/)) {
    const h = line.match(/^(#{2,3})\s+(.+?)\s*#*\s*$/);
    if (h) {
      const level = h[1].length;
      if (level === 2) part = h[2];
      current = { level, title: h[2], part: level === 3 ? part : null, pages: [], seen: new Set() };
      chapters.push(current);
      continue;
    }
    if (!current) { intro.push(line); continue; }
    for (const target of extractLinks(line)) {
      const note = v.resolve(target);
      const key = note ? note.title : target;
      if (current.seen.has(key) || isBook(v, key)) continue;
      current.seen.add(key);
      current.pages.push(note ? { title: note.title, note } : { title: target, note: null });
    }
  }
  const kept = chapters.filter(c => c.pages.length).map((c, i) => ({ ...c, index: i }));
  const cfg = booksOf(v).find(b => b.note === map.title);
  return { map, title: map.title, name: cfg.name, cloth: cfg.colour, light: cfg.light, intro: intro.join('\n').trim(), chapters: kept };
}

// A folder book: loose notes make the chapter "Pages", each subfolder a
// chapter of its own (notes at any depth below it), pages in title order.
function folderBookOf(v, name) {
  const want = String(name).toLowerCase();
  const cfg = booksOf(v).find(b => b.folder === name) || booksOf(v).find(b => b.folder?.toLowerCase() === want);
  if (!cfg) return null;
  const groups = new Map();
  const depth = cfg.folder.split('/').length;
  for (const n of v.library) {
    const parts = n.rel.split('/');
    if (parts.length <= depth || parts.slice(0, depth).join('/') !== cfg.folder) continue;
    const chapter = parts.length === depth + 1 ? '' : parts[depth];
    if (!groups.has(chapter)) groups.set(chapter, []);
    groups.get(chapter).push(n);
  }
  const chapters = [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b))).map((key, index) => ({
    level: 2, title: key || 'Pages', part: null, index,
    pages: groups.get(key).sort((a, b) => a.title.localeCompare(b.title)).map(note => ({ title: note.title, note })),
  }));
  return { map: null, folder: cfg.folder, title: cfg.folder, name: cfg.name, cloth: cfg.colour, light: cfg.light, intro: '', chapters };
}

export function books(v) {
  return booksOf(v).map(b => bookOf(v, bookId(b))).filter(Boolean);
}

// ---------- reading paths ----------

export function readingPaths(v) {
  return threadsOf(v);
}

export function pathOf(v, id) {
  return readingPaths(v).find(p => p.id === id) || null;
}

// ---------- where a page sits: prev / next ----------

// via is "path:<id>" or "book:<title>:<chapter index>".
export function contextOf(v, via, title) {
  if (!via) return null;
  if (via.startsWith('path:')) {
    const p = pathOf(v, via.slice(5));
    if (!p) return null;
    const notes = p.notes.map(t => v.resolve(t)).filter(Boolean);
    const i = notes.findIndex(n => n.title === title);
    if (i < 0) return null;
    return {
      kind: 'path', label: p.title, href: `/path/${encodeURIComponent(p.id)}`,
      position: `${i + 1} of ${notes.length}`,
      prev: notes[i - 1] ? { note: notes[i - 1], via } : null,
      next: notes[i + 1] ? { note: notes[i + 1], via } : null,
      end: i === notes.length - 1,
    };
  }
  if (via.startsWith('book:')) {
    const rest = via.slice(5);
    const cut = rest.lastIndexOf(':');
    const book = bookOf(v, rest.slice(0, cut));
    const ci = Number(rest.slice(cut + 1));
    if (!book || !book.chapters[ci]) return null;
    const live = (c) => c.pages.filter(p => p.note);
    const pages = live(book.chapters[ci]);
    const i = pages.findIndex(p => p.note.title === title);
    if (i < 0) return null;
    let next = pages[i + 1] ? { note: pages[i + 1].note, via } : null;
    let nextChapter = null;
    if (!next) {
      for (let j = ci + 1; j < book.chapters.length; j++) {
        const first = live(book.chapters[j])[0];
        if (first) {
          next = { note: first.note, via: `book:${book.title}:${j}` };
          nextChapter = book.chapters[j].title;
          break;
        }
      }
    }
    return {
      kind: 'book', label: book.name, chapter: book.chapters[ci].title,
      href: `/book/${encodeURIComponent(book.title)}#ch-${ci}`,
      position: `${i + 1} of ${pages.length}`,
      prev: pages[i - 1] ? { note: pages[i - 1].note, via } : null,
      next, nextChapter, cloth: book.cloth,
    };
  }
  return null;
}

// The pages around this one: its chapter or thread, or for a page no book
// shelves, the others of its kind (headed by the `neighbours` setting).
export function neighboursOf(v, note, via) {
  if (via?.startsWith('path:')) {
    const p = pathOf(v, via.slice(5));
    if (p) return { label: p.title, href: `/path/${encodeURIComponent(p.id)}`, via, notes: p.notes.map(t => v.resolve(t)).filter(Boolean) };
  }
  if (via?.startsWith('book:')) {
    const rest = via.slice(5);
    const cut = rest.lastIndexOf(':');
    const book = bookOf(v, rest.slice(0, cut));
    const c = book?.chapters[Number(rest.slice(cut + 1))];
    if (c) return { label: c.title, book: book.name, href: `/book/${encodeURIComponent(book.title)}#ch-${c.index}`, via, notes: c.pages.filter(p => p.note).map(p => p.note) };
  }
  if (!note.type || !isPage(v, note)) return null;
  const kin = v.library.filter(n => n.type === note.type).sort((a, b) => a.title.localeCompare(b.title));
  if (kin.length < 2) return null;
  return { label: (Object.hasOwn(neighbourHeadings(v), note.type) && neighbourHeadings(v)[note.type]) || 'Others of this kind', href: null, via: '', notes: kin };
}

// Every place a note appears in the books.
export function shelvesOf(v, title) {
  const out = [];
  for (const b of books(v)) {
    for (const c of b.chapters) {
      if (c.pages.some(p => p.note && p.note.title === title)) {
        out.push({ book: b, chapter: c });
      }
    }
  }
  return out;
}

// ---------- voices: a room per person ----------

// Whose voice a page is in comes from the voices rules: see voices.js.
export { voiceOf };

const bare = (s) => String(s).replace(/\[\[|\]\]/g, '').replace(/\s*\(.*\)\s*$/, '').trim();

// A voice with a note of its own: a voice type or a person type in the sources settings.
const isVoiceNote = (v, n) => { const s = sourcesOf(v); return !!n && (s.voiceTypes.includes(n.type) || s.personTypes.includes(n.type)); };

// The name a voice goes by: its note's title when it has one.
function canonicalVoice(v, raw) {
  const name = bare(raw);
  const { skip } = sourcesOf(v);
  if (!name || (skip && skip.test(name)) || /^\d/.test(name)) return null;
  const hit = v.resolve(name);
  if (isVoiceNote(v, hit)) return hit.title;
  // "Ana Lopez" speaks for the note called "Ana".
  const first = v.library.find(n => isVoiceNote(v, n) && name.startsWith(n.title + ' '));
  return first ? first.title : name;
}

// Everything a note names as a voice: its source fields, then its speaker.
function namedVoices(v, note) {
  const { speaker } = sourcesOf(v);
  const said = speaker && typeof note.fm[speaker] === 'string' ? [note.fm[speaker]] : [];
  return [...rawSources(v, note), ...said];
}

// Every voice with the pages that came through it (sources, speaker) and
// the pages that mention its note.
export function voices(v) {
  const rooms = new Map();
  const room = (name) => {
    if (!rooms.has(name)) {
      const note = v.resolve(name);
      rooms.set(name, { name, note: isVoiceNote(v, note) ? note : null, came: [], mentions: [] });
    }
    return rooms.get(name);
  };
  // Every teacher, practitioner and channel has a room, even if no page credits it yet.
  const { voiceTypes } = sourcesOf(v);
  for (const n of v.library) if (voiceTypes.includes(n.type)) room(n.title);
  for (const n of v.library) {
    const raw = namedVoices(v, n);
    const seen = new Set();
    for (const r of raw) {
      const name = canonicalVoice(v, r);
      if (!name || seen.has(name) || name === n.title) continue;
      seen.add(name);
      room(name).came.push(n);
    }
  }
  for (const r of rooms.values()) {
    if (!r.note) continue;
    const came = new Set(r.came.map(n => n.title));
    r.mentions = v.backlinksOf(r.note.title).filter(n => !n.backroom && !isBook(v, n.title) && !came.has(n.title));
  }
  return [...rooms.values()].filter(r => r.came.length || r.mentions.length).sort((a, b) => b.came.length - a.came.length || a.name.localeCompare(b.name));
}

export function voiceRoom(v, name) {
  const want = canonicalVoice(v, name) || name;
  return voices(v).find(r => r.name === want) || null;
}

// Names in a voice line that have a room of their own.
export function voiceNames(v, note) {
  const raw = namedVoices(v, note);
  return [...new Set(raw.map(r => canonicalVoice(v, r)).filter(Boolean))];
}

// ---------- new on the shelves ----------

const NEW_DAYS = 14;

// Pages added or changed in the last two weeks that you haven't opened
// since they changed. Newest first.
export function newOnShelves(v, state, now = Date.now()) {
  const since = now - NEW_DAYS * 864e5;
  return v.library
    .filter(n => isPage(v, n) && n.mtime > since && !(state.opened[n.title] >= n.mtime))
    .map(n => ({ note: n, changed: !!state.opened[n.title] }))
    .sort((a, b) => b.note.mtime - a.note.mtime);
}

// ---------- history: what was added, day by day ----------

let added = { head: null, map: new Map() };

// When each note first appeared, from the vault's own git history.
// Renames carry the original date. Read-only: git log only.
function addedDates() {
  let head = '';
  try { head = execFileSync('git', ['-C', VAULT, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return added.map; }
  if (added.head === head) return added.map;
  const map = new Map();
  try {
    const out = execFileSync('git', ['-C', VAULT, '-c', 'core.quotePath=false', 'log', '--reverse', '-M', '--name-status', '--format=@%aI', '--', '*.md'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const unq = (s) => s.replace(/^"(.*)"$/, '$1');
    let date = null;
    for (const line of out.split('\n')) {
      if (line.startsWith('@')) { date = line.slice(1); continue; }
      const parts = line.split('\t');
      if (parts.length < 2) continue;
      const st = parts[0];
      if (st === 'A') { const p = unq(parts[1]); if (!map.has(p)) map.set(p, date); }
      else if (st[0] === 'R') { const from = unq(parts[1]); map.set(unq(parts[2]), map.get(from) || date); map.delete(from); }
      else if (st === 'D') map.delete(unq(parts[1]));
    }
  } catch {}
  added = { head, map };
  return map;
}

// Every page in the library with an estimate of the day it was added,
// newest first: a recording's processing date when it has one, otherwise
// the earlier of the file's creation and its first commit (a file can't be
// committed before it exists; a save that replaces the file makes its
// creation date late, never early).
export function history(v) {
  const map = addedDates();
  const bookOfTitle = new Map();
  for (const b of books(v)) for (const c of b.chapters) for (const p of c.pages) {
    if (p.note && !bookOfTitle.has(p.note.title)) bookOfTitle.set(p.note.title, b.title);
  }
  return v.library
    .filter(n => isPage(v, n))
    .map(n => {
      const field = historyOf(v).dateField;
      const processed = field && n.fm[field] ? Date.parse(String(n.fm[field])) : NaN;
      const committed = map.has(n.rel) ? Date.parse(map.get(n.rel)) : Infinity;
      const at = Number.isFinite(processed) ? processed : Math.min(n.birthtime || Infinity, committed, n.mtime);
      return { note: n, at, book: bookOfTitle.get(n.title) || null };
    })
    .sort((a, b) => b.at - a.at || a.note.title.localeCompare(b.note.title));
}

// The vault's own record of what happened: the entries of the note named in the
// `history.log` setting, each with its date, its title and the pages it touched.
export function logEntries(v) {
  const setting = historyOf(v).log;
  if (!setting) return [];
  const log = [...v.backroom, ...v.library].find(n => n.rel === setting.file);
  if (!log) return [];
  const heading = new RegExp(setting.heading);
  const out = [];
  let cur = null;
  for (const line of log.body.split(/\r?\n/)) {
    const h = line.match(heading);
    if (h && h[1] && h[2]) { cur = { date: h[1], title: h[2], text: [] }; out.push(cur); continue; }
    if (/^##\s/.test(line)) { cur = null; continue; }
    if (cur) cur.text.push(line);
  }
  for (const e of out) {
    const seen = new Set();
    e.pages = [];
    for (const t of extractLinks(e.text.join('\n'))) {
      const n = v.resolve(t);
      if (!n || n.backroom || isBook(v, n.title) || seen.has(n.title)) continue;
      seen.add(n.title);
      e.pages.push(n);
    }
    delete e.text;
  }
  return out;
}

// ---------- questions you're holding ----------

const firstWord = (s) => String(s || '').trim().split(/[\s—,;:]/)[0].toLowerCase();

const statusOf = (v, n) => String(n.fm[fieldsOf(v).status] ?? '');

// Is this note a question that hasn't been settled?
export function isHeldQuestion(v, n) {
  const q = questionsOf(v);
  if (!q.types.includes(n.type)) return false;
  const settled = Object.hasOwn(q.settled, n.type) ? q.settled[n.type] : [];
  return !settled.includes(firstWord(statusOf(v, n)));
}

// Does its status say it is partly settled?
export function isPartlySettled(v, n) {
  const st = statusOf(v, n).trim().toLowerCase();
  return questionsOf(v).partly.some(w => st.startsWith(w));
}

export function heldQuestions(v, now = new Date()) {
  const q = questionsOf(v);
  const month = localDate(now).slice(0, 7);
  const held = v.library.filter(n => isHeldQuestion(v, n));
  const reviewOf = (n) => (q.review && n.fm[q.review] ? String(n.fm[q.review]).slice(0, 7) : null);
  const ripe = held.filter(n => reviewOf(n) && reviewOf(n) <= month).sort((a, b) => reviewOf(a).localeCompare(reviewOf(b)));
  const rest = held.filter(n => !ripe.includes(n));
  const isSeed = (n) => q.seed.includes(firstWord(statusOf(v, n)));
  return {
    ripe,
    open: rest.filter(n => !isSeed(n)).sort((a, b) => a.title.localeCompare(b.title)),
    seeds: rest.filter(isSeed).sort((a, b) => a.title.localeCompare(b.title)),
    total: held.length,
    reviewOf,
  };
}

// ---------- state (the app's own, never the vault) ----------

const STATE_FILE = () => path.join(DATA, 'state.json');

export function readState() {
  try { return { opened: {}, read: {}, last: null, today: null, ...JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')) }; }
  catch { return { opened: {}, read: {}, last: null, today: null }; }
}

export function writeState(s) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = STATE_FILE() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STATE_FILE());
}

export function updateState(fn) {
  const s = readState();
  fn(s);
  writeState(s);
  return s;
}

// ---------- today's page ----------

const RECENT_DAYS = 30;

export const localDate = (d = new Date()) => d.toLocaleDateString('sv-SE'); // YYYY-MM-DD

function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}

// One page per day, chosen once and kept for the day. Prefers pages not
// opened in the last month.
export function todaysPage(v, state, now = new Date()) {
  const date = localDate(now);
  if (state.today?.date === date) {
    const kept = v.resolve(state.today.title);
    if (kept) return { note: kept, changed: false };
  }
  const candidates = v.library.filter(n => isPage(v, n) && (!todayOf(v).types.length || todayOf(v).types.includes(n.type))).sort((a, b) => a.title.localeCompare(b.title));
  if (!candidates.length) return { note: null, changed: false };
  const cutoff = now.getTime() - RECENT_DAYS * 864e5;
  const fresh = candidates.filter(n => !(state.opened[n.title] > cutoff));
  const pool = fresh.length ? fresh : candidates;
  const note = pool[hash(date) % pool.length];
  state.today = { date, title: note.title };
  return { note, changed: true };
}
