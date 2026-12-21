// The Reading Room's settings: one optional file, `reading-room.yaml`, in the
// vault root. A missing file is normal. Anything it gets wrong is reported as
// a plain sentence and the setting falls back to its default; the Reading Room
// never refuses to open because of it.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { validateSources, validateVoices, VOICE_KEYS } from './voices.js';

export const SETTINGS_FILE = 'reading-room.yaml';

// Every setting and its default. Each later task adds its keys here, with one
// entry in VALIDATORS below.
// The words the Reading Room uses for your devices: "the Mac", "the iPad".
export function defaultWords(platform = process.platform) {
  return { computer: platform === 'darwin' ? 'Mac' : 'computer', tablet: 'device' };
}

// Where notes name their voices; see voices.js. Kept here so no module reads
// another's constants while the settings, voices and library modules load.
export const SOURCES_DEFAULTS = {
  fields: ['sources'], speaker: null, roleField: null, practitionerRoles: null, skip: null, voiceTypes: [], personTypes: [],
};

// The voices section of the Reading Room: its name, its introduction, how the
// voices are grouped on the page, and the order of pages inside a voice's room.
export const ROOMS_DEFAULTS = {
  title: 'Voices',
  lede: 'The people and sources named in your notes, each with every page that came through them.',
  groups: [],
  otherHeading: 'Everyone',
  order: [],
};

// The open-questions room: which note types are questions, which statuses mean
// settled, and the page's own words.
export const QUESTIONS_DEFAULTS = {
  types: ['question'],
  settled: { question: ['answered', 'dropped'] },
  seed: [],
  partly: [],
  review: null,
  title: 'Open questions',
  lede: 'The questions still open in your notes.',
};

// The frontmatter fields the Reading Room reads a note's kind and progress from.
export const FIELDS_DEFAULTS = { type: 'type', status: 'status' };

export const PAGES_DEFAULTS = { requireType: false };
export const TODAY_DEFAULTS = { types: [] };
export const HISTORY_DEFAULTS = { dateField: null, log: null };
export const LOG_DEFAULTS = { file: null, heading: null, noun: 'entry', plural: 'entries' };

export const LIBRARIAN_DEFAULTS = { voices: "the page's type, if it has one", gapTypes: [], apart: "Never present a source's claim as the reader's own, or as fact." };

export const DEFAULTS = {
  books: null, // not set: the vault's own shape suggests books (see defaultBooks)
  fields: FIELDS_DEFAULTS,
  backroom: { folders: ['templates', '_templates', 'Templates'], files: [], lede: 'Working files kept out of the library: templates, logs and the like. They are here when you want them.' },
  words: defaultWords(),
  sources: SOURCES_DEFAULTS,
  voices: [],
  rooms: ROOMS_DEFAULTS,
  questions: QUESTIONS_DEFAULTS,
  pages: PAGES_DEFAULTS,
  today: TODAY_DEFAULTS,
  neighbours: {},
  history: HISTORY_DEFAULTS,
  threads: [],
  librarian: LIBRARIAN_DEFAULTS,
};

// key -> (value, report) => cleaned value. Throw an Error saying what is wrong
// ("should be a list of text") when the whole value is unusable, or call
// report('...') for each part that is dropped while the rest is kept. The
// messages are shown to the owner as is.
export const VALIDATORS = {
  books: validateBooks,
  fields: validateFields,
  backroom: validateBackroom,
  words: validateWords,
  sources: validateSources,
  voices: validateVoices,
  rooms: validateRooms,
  questions: validateQuestions,
  pages: validatePages,
  today: validateToday,
  neighbours: validateNeighbours,
  history: validateHistory,
  threads: validateThreads,
  librarian: validateLibrarian,
};

const isMap = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const short = (x) => typeof x === 'string' && x.trim() && x.length <= 200;
const wordList = (x) => Array.isArray(x) && x.every(t => typeof t === 'string' && t.trim());

// The questions section: `types`, `settled` ({ type: [status words] }), `seed`,
// `partly` (status words), `review` (a date field) and the page's `title` and `lede`.
function validateFields(value, report) {
  if (!isMap(value)) throw new Error('should have "type" and "status", each the name of a frontmatter field');
  const out = { ...FIELDS_DEFAULTS };
  const like = { type: 'kind', status: 'state' };
  for (const [k, x] of Object.entries(value)) {
    if (!Object.hasOwn(like, k)) { report(`"${k}" isn't a setting here; use "type" or "status"`); continue; }
    if (typeof x !== 'string' || !x.trim()) { report(`"${k}" should be the name of a frontmatter field, like ${like[k]}`); continue; }
    out[k] = x.trim();
  }
  return out;
}

function validateQuestions(value, report) {
  if (!isMap(value)) throw new Error('should have settings like "types" and "settled"');
  const out = structuredClone(QUESTIONS_DEFAULTS);
  let settledGiven = false;
  for (const [k, x] of Object.entries(value)) {
    switch (k) {
      case 'types': case 'seed': case 'partly':
        if (!wordList(x)) { report(`"${k}" should be a list of text`); break; }
        out[k] = x.map(t => t.trim()).map(t => (k === 'types' ? t : t.toLowerCase()));
        break;
      case 'settled': {
        if (!isMap(x)) { report('"settled" should list the status words that mean settled, for each type'); break; }
        settledGiven = true;
        out.settled = {};
        for (const [type, words] of Object.entries(x)) {
          if (!wordList(words)) { report(`settled: "${type}" should be a list of status words`); continue; }
          out.settled[type] = words.map(t => t.trim().toLowerCase());
        }
        break;
      }
      case 'review':
        if (x !== null && !(typeof x === 'string' && x.trim())) { report('"review" should be the name of a date field, or empty'); break; }
        out.review = x === null ? null : x.trim();
        break;
      case 'title': case 'lede':
        if (!short(x)) { report(`"${k}" should be a short piece of text`); break; }
        out[k] = x.trim();
        break;
      default: report(`"${k}" isn't a setting here`);
    }
  }
  // Types you name yourself start with nothing settled, not the defaults for "question".
  if (!settledGiven && value.types !== undefined) out.settled = {};
  return out;
}

// The librarian section: `voices` finishes the sentence "Each page says whose voice
// it is: …" in its instructions; `gapTypes` are the note types it looks in for pages
// with a gap waiting to be written (none listed: every page).
function validateLibrarian(value, report) {
  if (!isMap(value)) throw new Error('should have settings like "voices"');
  const out = structuredClone(LIBRARIAN_DEFAULTS);
  for (const [k, x] of Object.entries(value)) {
    if (k === 'voices') {
      if (typeof x !== 'string' || !x.trim() || x.length > 300 || /[\r\n]/.test(x)) { report('"voices" should be one short line, like "the reader\'s own words, a teacher, an open question"'); continue; }
      out.voices = x.trim().replace(/\.$/, '');
    } else if (k === 'apart') {
      if (typeof x !== 'string' || !x.trim() || x.length > 300 || /[\r\n]/.test(x)) { report('"apart" should be one short sentence'); continue; }
      out.apart = x.trim();
    } else if (k === 'gapTypes') {
      if (!wordList(x)) { report('"gapTypes" should be a list of note types'); continue; }
      out.gapTypes = x.map(t => t.trim());
    } else report(`"${k}" isn't a setting here`);
  }
  return out;
}

// Threads: strings of pages read in order. Either a list here, each with an
// `id`, a `title`, an optional `about` and `notes` (titles), or `{ file: 'path.yaml' }`:
// a file in the vault holding that same list.
function validateThreadList(list, report) {
  if (!Array.isArray(list)) throw new Error('should be a list, each with an id, a title and notes');
  const out = [];
  list.forEach((t, i) => {
    if (!isMap(t)) return report(`item ${i + 1} should have an id, a title and notes`);
    const id = typeof t.id === 'string' ? t.id.trim() : '';
    if (!id || id.length > 100) return report(`item ${i + 1} needs an "id": a short word like "slow-mornings"`);
    if (out.some(o => o.id === id)) return report(`"${id}" is listed twice`);
    if (!short(t.title)) return report(`"${id}" needs a short "title"`);
    if (t.about != null && typeof t.about !== 'string') return report(`"${id}" has an "about" that isn't text`);
    if (!wordList(t.notes)) return report(`"${id}" needs "notes": a list of note titles`);
    out.push({ id, title: t.title.trim(), ...(t.about != null ? { about: t.about } : {}), notes: t.notes.map(n => n.trim()) });
  });
  return out;
}

function validateThreads(value, report) {
  if (isMap(value)) {
    for (const k of Object.keys(value)) if (k !== 'file') report(`"${k}" isn't a setting here; use "file"`);
    if (typeof value.file !== 'string' || !value.file.trim()) throw new Error('should be a list of threads, or a "file" in your vault that holds them');
    const file = clean(value.file);
    if (path.isAbsolute(file) || /^[a-z]:/i.test(file) || file.split('/').includes('..')) throw new Error('"file" should be a path inside your vault, like "threads.yaml"');
    return { file };
  }
  return validateThreadList(value, report);
}

// Reads a threads file from inside the vault. Never writes. Returns the threads
// and what went wrong, in plain sentences.
function readThreadsFile(vaultDir, file) {
  const problems = [];
  try {
    const root = fs.realpathSync(vaultDir);
    const full = fs.realpathSync(path.join(root, file));
    if (full !== root && !full.startsWith(root + path.sep)) return { threads: [], problems: ['threads: "file" points outside your vault'] };
    const st = fs.statSync(full);
    if (!st.isFile()) return { threads: [], problems: [`threads: ${file} isn't a file`] };
    if (st.size > 1_000_000) return { threads: [], problems: [`threads: ${file} is too big to be a list of threads`] };
    const doc = YAML.parseDocument(fs.readFileSync(full, 'utf8'));
    if (doc.errors.length) return { threads: [], problems: [`threads: ${file} isn't valid YAML`] };
    const data = doc.toJS();
    if (data == null) return { threads: [], problems };
    try { return { threads: validateThreadList(data, (m) => problems.push(`threads: ${file}: ${m}`)), problems }; } catch (err) {
      return { threads: [], problems: [`threads: ${file} ${err.message}`] };
    }
  } catch { return { threads: [], problems: [`threads: couldn't read ${file}`] }; }
}

// The pages section: `requireType` leaves out notes that have no type.
function validatePages(value, report) {
  if (!isMap(value)) throw new Error('should have settings like "requireType"');
  const out = { ...PAGES_DEFAULTS };
  for (const [k, x] of Object.entries(value)) {
    if (k !== 'requireType') { report(`"${k}" isn't a setting here`); continue; }
    if (typeof x !== 'boolean') { report('"requireType" should be true or false'); continue; }
    out.requireType = x;
  }
  return out;
}

// The today section: `types` limits the page of the day to these note types.
function validateToday(value, report) {
  if (!isMap(value)) throw new Error('should have a list of "types"');
  const out = { ...TODAY_DEFAULTS };
  for (const [k, x] of Object.entries(value)) {
    if (k !== 'types') { report(`"${k}" isn't a setting here`); continue; }
    if (!wordList(x)) { report('"types" should be a list of note types'); continue; }
    out.types = x.map(t => t.trim());
  }
  return out;
}

// Headings for "the pages around this one", by note type.
function validateNeighbours(value, report) {
  if (!isMap(value)) throw new Error('should list a heading for each note type, like "idea: Other ideas"');
  const out = {};
  for (const [type, heading] of Object.entries(value)) {
    if (!short(heading)) { report(`"${type}" should have a short heading`); continue; }
    out[type] = heading.trim();
  }
  return out;
}

// The history section: `dateField` (a frontmatter date that says when a page was
// added) and `log` ({ file, heading, noun, plural }): a note of dated entries.
// `heading` is a pattern for an entry's "## " line with two groups: the date, then the title.
function validateHistory(value, report) {
  if (!isMap(value)) throw new Error('should have settings like "dateField" and "log"');
  const out = structuredClone(HISTORY_DEFAULTS);
  for (const [k, x] of Object.entries(value)) {
    if (k === 'dateField') {
      if (x !== null && !(typeof x === 'string' && x.trim())) { report('"dateField" should be the name of a frontmatter field, or empty'); continue; }
      out.dateField = x === null ? null : x.trim();
    } else if (k === 'log') {
      if (x === null) { out.log = null; continue; }
      if (!isMap(x)) { report('"log" should have a "file" and a "heading"'); continue; }
      const log = { ...LOG_DEFAULTS };
      let ok = true;
      for (const [lk, lx] of Object.entries(x)) {
        if (lk === 'file' || lk === 'noun' || lk === 'plural') {
          if (!short(lx)) { report(`log: "${lk}" should be short text`); ok = false; continue; }
          log[lk] = lk === 'file' ? clean(lx) : lx.trim();
        } else if (lk === 'heading') {
          let groups = -1;
          try { groups = new RegExp(`${lx}|`).exec('').length - 1; } catch { report('log: "heading" isn\'t a valid pattern'); ok = false; continue; }
          if (groups < 2) { report('log: "heading" needs two groups in brackets: the date, then the title'); ok = false; continue; }
          log.heading = String(lx);
        } else report(`log: "${lk}" isn't a setting here`);
      }
      if (ok && !log.file) { report('log needs a "file": the note that holds the entries'); ok = false; }
      if (ok && !log.heading) { report('log needs a "heading": a pattern for an entry\'s line, with the date and the title as its two groups'); ok = false; }
      if (ok && x.noun && !x.plural) log.plural = log.noun + 's';
      if (ok) out.log = log;
    } else report(`"${k}" isn't a setting here`);
  }
  return out;
}

// The voices section: `title`, `lede`, `groups` ([{ key, heading }]), `otherHeading`, `order`.
function validateRooms(value, report) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('should have settings like "title" and "groups"');
  const out = structuredClone(ROOMS_DEFAULTS);
  const text = (x) => typeof x === 'string' && x.trim() && x.length <= 200;
  for (const [k, x] of Object.entries(value)) {
    switch (k) {
      case 'title': case 'lede': case 'otherHeading':
        if (!text(x)) { report(`"${k}" should be a short piece of text`); break; }
        out[k] = x.trim();
        break;
      case 'order':
        if (!Array.isArray(x) || !x.every(t => typeof t === 'string' && t.trim())) { report('"order" should be a list of note types, like [recording, concept]'); break; }
        out.order = x.map(t => t.trim());
        break;
      case 'groups': {
        if (!Array.isArray(x)) { report('"groups" should be a list, each with a "key" and a "heading"'); break; }
        out.groups = [];
        x.forEach((g, i) => {
          if (!g || typeof g !== 'object' || Array.isArray(g)) return report(`groups: item ${i + 1} should have a "key" and a "heading"`);
          if (g.key == null && g.names == null) return report(`groups: item ${i + 1} needs a "key" that is one of ${VOICE_KEYS.join(', ')}, or "names": a list of voices`);
          if (g.key != null && !VOICE_KEYS.includes(g.key)) return report(`groups: item ${i + 1} needs a "key" that is one of ${VOICE_KEYS.join(', ')}`);
          if (g.names != null && !(Array.isArray(g.names) && g.names.length && g.names.every(n => typeof n === 'string' && n.trim()))) return report(`groups: item ${i + 1} has "names" that aren't a list of names`);
          if (!text(g.heading)) return report(`groups: item ${i + 1} needs a "heading"`);
          if (g.key != null && out.groups.some(o => o.key === g.key)) return report(`groups: "${g.key}" is listed twice`);
          out.groups.push({ ...(g.key != null ? { key: g.key } : {}), ...(g.names != null ? { names: g.names.map(n => n.trim()) } : {}), heading: g.heading.trim() });
        });
        break;
      }
      default: report(`"${k}" isn't a setting here`);
    }
  }
  return out;
}

export const roomsOf = (v) => v?.settings?.rooms || ROOMS_DEFAULTS;

const HEX = /^#[0-9a-f]{6}$/i;
export const MAX_BOOKS = 8;

// A cloth colour lightened toward white: the nebula colour when `light` is
// not given.
export function lighten(hex, amount = 0.45) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return '#' + c.map(x => Math.round(x + (255 - x) * amount).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function validateBooks(value, report) {
  if (!Array.isArray(value)) throw new Error('should be a list, each with a note, a name and a colour');
  const books = [];
  const seen = new Set();
  value.forEach((b, i) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return report(`item ${i + 1} should have a note, a name and a colour`);
    if (b.folder != null) return folderBook(b, i);
    const note = typeof b.note === 'string' ? b.note.trim() : '';
    if (!note) return report(`item ${i + 1} needs a "note": the title of the note that is the book`);
    if (seen.has(note.toLowerCase())) return report(`"${note}" is listed twice`);
    if (typeof b.colour !== 'string' || !HEX.test(b.colour.trim())) return report(`"${note}" needs a "colour" like #2F4260`);
    if (b.light != null && !(typeof b.light === 'string' && HEX.test(b.light.trim()))) return report(`"${note}" has a "light" that isn't a colour like #6E7FE0`);
    if (b.name != null && typeof b.name !== 'string') return report(`"${note}" has a "name" that isn't text`);
    if (books.length >= MAX_BOOKS) return report(`only the first ${MAX_BOOKS} books are used; "${note}" is left out`);
    seen.add(note.toLowerCase());
    const colour = b.colour.trim();
    books.push({
      note,
      name: (b.name || '').trim() || note,
      colour,
      light: b.light ? b.light.trim() : lighten(colour),
    });
  });
  return books;

  // A folder as a book: its loose notes and each subfolder become chapters.
  function folderBook(b, i) {
    if (b.note != null) return report(`item ${i + 1} should have a "note" or a "folder", not both`);
    const folder = typeof b.folder === 'string' ? clean(b.folder) : '';
    if (!folder || path.isAbsolute(folder) || folder.split('/').includes('..')) return report(`item ${i + 1} needs a "folder": a folder in your vault, like Reading`);
    if (seen.has('/' + folder.toLowerCase())) return report(`"${folder}" is listed twice`);
    if (b.colour != null && !(typeof b.colour === 'string' && HEX.test(b.colour.trim()))) return report(`"${folder}" has a "colour" that isn't a colour like #2F4260`);
    if (b.light != null && !(typeof b.light === 'string' && HEX.test(b.light.trim()))) return report(`"${folder}" has a "light" that isn't a colour like #6E7FE0`);
    if (b.name != null && typeof b.name !== 'string') return report(`"${folder}" has a "name" that isn't text`);
    if (books.length >= MAX_BOOKS) return report(`only the first ${MAX_BOOKS} books are used; "${folder}" is left out`);
    seen.add('/' + folder.toLowerCase());
    const colour = b.colour ? b.colour.trim() : null;
    books.push({
      folder,
      ...((b.name || '').trim() ? { name: b.name.trim() } : {}),
      ...(colour ? { colour, light: b.light ? b.light.trim() : lighten(colour) } : b.light ? { light: b.light.trim() } : {}),
    });
  }
}

// Cloth and nebula colours for books the vault suggests itself.
export const DEFAULT_CLOTHS = [
  ['#34506B', '#6E8FE0'], ['#7A4458', '#D06A98'], ['#3E5A4C', '#4FB08A'], ['#8A6A33', '#E0A85A'],
  ['#5B4A72', '#A07AE0'], ['#2F6268', '#4FB8C0'], ['#8C5238', '#E07A50'], ['#55603A', '#A8C05A'],
];

// Books when the settings name none: the notes of type `moc` (maps of
// content), in title order; else each top-level folder holding at least three
// notes, in name order. At most eight.
export function defaultBooks(v) {
  const cloth = (i) => ({ colour: DEFAULT_CLOTHS[i][0], light: DEFAULT_CLOTHS[i][1] });
  const byTitle = (a, b) => a.localeCompare(b);
  const maps = [...new Set(v.library.filter(n => n.type === 'moc').map(n => n.title))].sort(byTitle).slice(0, MAX_BOOKS);
  if (maps.length) return maps.map((note, i) => ({ note, name: note.replace(/\s+(moc|map)$/i, '') || note, ...cloth(i) }));
  const counts = new Map();
  for (const n of v.library) {
    const cut = n.rel.indexOf('/');
    if (cut > 0) counts.set(n.rel.slice(0, cut), (counts.get(n.rel.slice(0, cut)) || 0) + 1);
  }
  return [...counts].filter(([, c]) => c >= 3).map(([f]) => f).sort(byTitle).slice(0, MAX_BOOKS)
    .map((folder, i) => ({ folder, name: folder, ...cloth(i) }));
}

const clean = (p) => p.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');

// Working files kept out of the library and listed in the back room: whole
// folders (at any depth of the path you give) and single files.
function validateBackroom(value, report) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('should have "folders" and "files", each a list of text');
  const out = structuredClone(DEFAULTS.backroom);
  for (const [key, list] of Object.entries(value)) {
    if (key === 'lede') {
      if (typeof list !== 'string' || !list.trim() || list.length > 300 || /[\r\n]/.test(list)) report('"lede" should be one short sentence');
      else out.lede = list.trim();
      continue;
    }
    if (key !== 'folders' && key !== 'files') { report(`"${key}" isn't a setting here; use "folders", "files" or "lede"`); continue; }
    if (!Array.isArray(list)) { report(`"${key}" should be a list of text`); continue; }
    out[key] = [];
    for (const item of list) {
      const name = typeof item === 'string' ? clean(item) : '';
      if (!name) { report(`"${key}" has an item that isn't text`); continue; }
      if (!out[key].includes(name)) out[key].push(name);
    }
  }
  return out;
}

// The words for your devices, used wherever the Reading Room names them.
function validateWords(value, report) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('should have "computer" and "tablet", each a word');
  const out = defaultWords();
  for (const [key, word] of Object.entries(value)) {
    if (key !== 'computer' && key !== 'tablet') { report(`"${key}" isn't a setting here; use "computer" or "tablet"`); continue; }
    if (typeof word !== 'string' || !word.trim() || word.length > 30) { report(`"${key}" should be a short word, like ${key === 'computer' ? 'Mac' : 'iPad'}`); continue; }
    out[key] = word.trim();
  }
  return out;
}

// Fills your computer word into the page script, which holds it inside a
// quoted string: escaped so any word leaves the script valid, and inserted
// literally (no `$` patterns).
export function fillScript(text, computer) {
  const safe = JSON.stringify(String(computer)).slice(1, -1).replaceAll("'", "\\'");
  return text.replaceAll('__COMPUTER__', () => safe);
}

export const wordsOf = (v) => v?.settings?.words || defaultWords();

// Is this note path in the back room?
export function inBackroom(rel, backroom = DEFAULTS.backroom) {
  if (backroom.files.includes(rel)) return true;
  return backroom.folders.some(f => rel === f || rel.startsWith(f + '/'));
}

const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
// "The four books": a number as a word up to eight, then the numeral.
export const countWord = (n) => WORDS[n] || String(n);

// Settings that depend on the vault's notes. Returns the snapshot's settings
// and problems: a book whose note doesn't exist is left out and reported, and
// each book's note is the note's own title.
export function bindSettings(v, settings, problems, vaultDir = null) {
  const out = [...problems];
  v.vaultDir = vaultDir;
  v.threadsFile = null;
  if (!Array.isArray(settings.threads) && settings.threads?.file) {
    if (vaultDir) {
      const r = readThreadsFile(vaultDir, settings.threads.file);
      out.push(...r.problems);
      v.threadsFile = { key: threadsKey(vaultDir, settings.threads.file), threads: r.threads };
    } else out.push('threads: no vault to read the "file" from');
  }
  // A note's type comes from the field the settings name ("type" unless told otherwise).
  const typeField = settings.fields?.type || FIELDS_DEFAULTS.type;
  for (const n of v.notes || []) n.type = typeof n.fm[typeField] === 'string' ? n.fm[typeField] : null;
  const books = [];
  if (settings.books == null) books.push(...defaultBooks(v));
  else for (const b of settings.books) {
    if (b.folder != null) {
      const want = b.folder.toLowerCase() + '/';
      const hit = v.library.find(n => n.rel.toLowerCase().startsWith(want));
      if (!hit) { out.push(`books: no folder called "${b.folder}" with notes in it`); continue; }
      const folder = hit.rel.slice(0, b.folder.length);
      if (books.some(x => x.folder === folder)) { out.push(`books: "${b.folder}" is listed twice`); continue; }
      const [colour, light] = DEFAULT_CLOTHS[books.length % DEFAULT_CLOTHS.length];
      books.push({ folder, name: b.name || folder, colour: b.colour || colour, light: b.light || (b.colour ? lighten(b.colour) : light) });
      continue;
    }
    const n = v.resolve(b.note);
    if (!n || n.backroom) { out.push(`books: no note called "${b.note}"`); continue; }
    if (books.some(x => x.note === n.title)) { out.push(`books: "${b.note}" is listed twice`); continue; }
    books.push({ ...b, note: n.title });
  }
  v.settings = { ...settings, books };
  v.settingsProblems = out;
  return v;
}

function threadsKey(vaultDir, file) {
  try { const st = fs.statSync(path.join(vaultDir, file)); return `${st.mtimeMs}:${st.size}`; } catch { return 'none'; }
}

// The threads, in order. A threads file is read again when it changes.
export function threadsOf(v) {
  const t = v?.settings?.threads;
  if (Array.isArray(t)) return t;
  if (!t?.file || !v.vaultDir) return [];
  const key = threadsKey(v.vaultDir, t.file);
  if (!v.threadsFile || v.threadsFile.key !== key) v.threadsFile = { key, threads: readThreadsFile(v.vaultDir, t.file).threads };
  return v.threadsFile.threads;
}
export const librarianOf = (v) => v?.settings?.librarian || LIBRARIAN_DEFAULTS;

// Each book is { note, name, colour, light } (a map note's chapters are its
// headings) or, by default only, { folder, ... } (a top-level folder's chapters
// are its subfolders). bookId is what /book/, `via` and the cloud call it.
export const booksOf = (v) => v?.settings?.books || [];
export const bookId = (b) => b.note ?? b.folder;
// The notes that are books. No note is a folder book.
export const bookTitles = (v) => booksOf(v).filter(b => b.note).map(b => b.note);
export const isBook = (v, title) => bookTitles(v).includes(title);

export const questionsOf = (v) => v?.settings?.questions || QUESTIONS_DEFAULTS;
export const todayOf = (v) => v?.settings?.today || TODAY_DEFAULTS;
export const neighbourHeadings = (v) => v?.settings?.neighbours || {};
export const fieldsOf = (v) => v?.settings?.fields || FIELDS_DEFAULTS;
export const historyOf = (v) => v?.settings?.history || HISTORY_DEFAULTS;

// A real page: in the library, not one of the books, and (if the settings say
// so) with a type. Used by the wander, history, new and neighbour lists.
export function isPage(v, n) {
  if (!n || n.backroom || isBook(v, n.title)) return false;
  return !(v?.settings?.pages?.requireType) || !!n.type;
}

function cloneDefaults() {
  return structuredClone({ ...DEFAULTS, words: defaultWords() });
}

export function loadSettings(vaultDir) {
  const settings = cloneDefaults();
  const problems = [];
  let raw;
  try { raw = fs.readFileSync(path.join(vaultDir, SETTINGS_FILE), 'utf8'); } catch { return { settings, problems }; }

  const doc = YAML.parseDocument(raw);
  if (doc.errors.length) {
    const e = doc.errors[0];
    const line = e.linePos?.[0]?.line;
    const what = e.message.split('\n')[0].replace(/\s+at line \d+.*$/, '');
    problems.push(`${SETTINGS_FILE} isn't valid YAML${line ? ` (line ${line})` : ''}: ${what}`);
    return { settings, problems };
  }
  const data = doc.toJS();
  if (data == null) return { settings, problems };
  if (typeof data !== 'object' || Array.isArray(data)) {
    problems.push(`${SETTINGS_FILE} should be a list of "setting: value" lines`);
    return { settings, problems };
  }
  for (const [key, value] of Object.entries(data)) {
    const check = Object.hasOwn(VALIDATORS, key) ? VALIDATORS[key] : null;
    if (!check) { problems.push(`unknown setting: ${key}`); continue; }
    // A value that can't be used is reported, and the setting stays as if it were absent.
    try { settings[key] = check(value, (msg) => problems.push(`${key}: ${msg}`)); } catch (err) {
      problems.push(`${key}: ${err.message}`);
    }
  }
  return { settings, problems };
}
