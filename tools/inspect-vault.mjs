// Looks at a vault and prints its shape, for you or your AI to plan a
// reading-room.yaml from: folders, frontmatter fields and their values, map-like
// notes, links. With a settings file in the vault, it also shows what the
// Reading Room makes of it: problems, books, voice lines, questions, threads.
//
//   npm run inspect -- /path/to/vault
//
// Read-only: it never writes to the vault, and prints only to this terminal.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const arg = process.argv[2];
if (!arg || arg === '-h' || arg === '--help') {
  console.log('Usage: npm run inspect -- /path/to/your/vault');
  process.exit(arg ? 0 : 1);
}
const dir = path.resolve(arg.replace(/^~(?=$|\/)/, os.homedir()));
if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
  console.error(`No folder at ${dir}.`);
  process.exit(1);
}
process.env.READING_ROOM_VAULT = dir;
process.env.READING_ROOM_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-inspect-'));

try {
  const { vault } = await import('../src/vault.js');
  const { SETTINGS_FILE, booksOf, isPage, todayOf, fieldsOf } = await import('../src/settings.js');
  const { books, voices, voiceOf, heldQuestions, readingPaths, logEntries } = await import('../src/library.js');

  const v = vault();
  const all = [...v.library, ...v.backroom];
  const hasSettings = fs.existsSync(path.join(dir, SETTINGS_FILE));
  const out = [];
  const say = (s = '') => out.push(s);
  const head = (s) => { say(); say(`## ${s}`); };
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const top = (map, n) => [...map].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n);
  const tally = (xs) => { const m = new Map(); for (const x of xs) m.set(x, (m.get(x) || 0) + 1); return m; };

  say(`# ${dir}`);
  say(`${v.library.length} notes in the library, ${v.backroom.length} in the back room (working files). Settings file: ${hasSettings ? SETTINGS_FILE : 'none yet'}.`);

  head('Folders (notes in each, with subfolders)');
  const folders = tally(all.map(n => (n.rel.includes('/') ? n.rel.split('/')[0] : '(vault root)')));
  for (const [f, c] of top(folders, 40)) {
    const subs = tally(all.filter(n => n.rel.startsWith(f + '/') && n.rel.split('/').length > 2).map(n => n.rel.split('/')[1]));
    say(`- ${f}: ${c}${subs.size ? `  (${top(subs, 8).map(([s, k]) => `${s} ${k}`).join(', ')}${subs.size > 8 ? ', …' : ''})` : ''}`);
  }

  head('Frontmatter fields (notes that have each), with their commonest values');
  const keys = tally(all.flatMap(n => Object.keys(n.fm)));
  const show = (x) => (x instanceof Date ? x.toISOString().slice(0, 10) : typeof x === 'object' && x ? JSON.stringify(x) : String(x));
  for (const [k, c] of top(keys, 40)) {
    const values = tally(all.flatMap(n => [].concat(n.fm[k] ?? [])).map(show).filter(s => s.length <= 60));
    const dates = [...values.keys()].filter(s => /^\d{4}-\d{2}(-\d{2})?/.test(s));
    let detail;
    if (dates.length && dates.length >= values.size * 0.8) detail = `dates, ${dates.sort()[0]} to ${dates.sort().at(-1)}`;
    else if (values.size > 40) detail = `${values.size} different values, e.g. ${top(values, 6).map(([s, k]) => `${s} (${k})`).join(', ')}`;
    else detail = top(values, 12).map(([s, k]) => `${s} (${k})`).join(', ') + (values.size > 12 ? `, … ${values.size - 12} more` : '');
    say(`- ${k}: ${c} notes — ${detail || 'long text'}`);
  }
  if (!keys.size) say('- none: no note has frontmatter');

  head('Fields: where notes say what kind they are, and how far along');
  const fields = fieldsOf(v);
  const text = (x) => typeof x === 'string' && x.trim();
  const typed = v.library.filter(n => text(n.type)).length;
  const withStatus = v.library.filter(n => n.fm[fields.status] != null).length;
  say(`- type: read from "${fields.type}"; ${typed} of ${v.library.length} notes have one.`);
  say(`- status: read from "${fields.status}"; ${withStatus} notes have one.`);
  const suggest = {};
  if (!typed) {
    const enough = Math.max(2, Math.ceil(v.library.length * 0.3));
    const kinds = [...keys.keys()].filter(k => k !== fields.type && k !== fields.status).map(k => {
      const vals = v.library.map(n => n.fm[k]).filter(text);
      return { k, n: vals.length, distinct: new Set(vals).size, dated: vals.filter(x => /^\d{4}-\d{2}/.test(x)).length };
    }).filter(c => c.n >= enough && c.distinct >= 2 && c.distinct <= 20 && !c.dated).sort((a, b) => b.n - a.n);
    if (kinds.length) {
      suggest.type = kinds[0].k;
      say(`  No note has a "${fields.type}" field. "${kinds[0].k}" looks like it says what kind of note each is (${kinds[0].n} notes, ${kinds[0].distinct} different values)${kinds[1] ? `; also possible: ${kinds.slice(1, 3).map(c => `"${c.k}"`).join(', ')}` : ''}.`);
    } else say(`  No note has a "${fields.type}" field, and no other field looks like one. Voices can still come from folders (shelvedIn) and other fields.`);
  }
  if (!withStatus) {
    const progress = /^(open|answered|settled|unsettled|done|closed|resolved|seed|partly|dropped|draft|active|todo|in progress|finished|holding)\b/i;
    const states = [...keys.keys()].filter(k => k !== fields.status && k !== (suggest.type || fields.type) && v.library.some(n => text(n.fm[k]) && progress.test(n.fm[k])));
    if (states.length) {
      suggest.status = states[0];
      say(`  No note has a "${fields.status}" field. "${states[0]}" holds words like open or answered, so it may say how far along a note is.`);
    }
  }
  if (Object.keys(suggest).length) {
    say(`  To read these instead, decide this first, then add to ${SETTINGS_FILE}:`);
    say(`    fields: { ${Object.entries(suggest).map(([k, f]) => `${k}: ${f}`).join(', ')} }`);
    say('  Then rules, questions, today, neighbours and pages all use them under their usual names (type, status).');
  }

  head('Map-like notes (many links under ## headings): candidates for books');
  const mapLike = v.library
    .map(n => ({ n, links: n.links.length, heads: (n.body.match(/^#{2,3}\s/gm) || []).length }))
    .filter(x => x.n.type === 'moc' || (x.links >= 8 && x.heads >= 2))
    .sort((a, b) => b.links - a.links).slice(0, 15);
  for (const x of mapLike) say(`- ${x.n.title} (${x.n.rel}): ${x.links} links, ${x.heads} headings${x.n.type ? `, type ${x.n.type}` : ''}`);
  if (!mapLike.length) say('- none found: books will come from top-level folders unless you name map notes');

  head('Links');
  const linked = v.library.reduce((s, n) => s + n.links.length, 0);
  const alone = v.library.filter(n => !n.links.length && !v.backlinksOf(n.title).length).length;
  const hubs = v.library.map(n => [n.title, v.backlinksOf(n.title).length]).filter(([, c]) => c > 0);
  say(`${linked} links, ${(linked / Math.max(1, v.library.length)).toFixed(1)} per note; ${alone} notes link nowhere and nothing links to them.`);
  say(`Most linked to: ${top(hubs, 10).map(([t, c]) => `${t} (${c})`).join(', ') || 'nothing yet'}`);
  // Links to notes that don't exist: in a map note or a thread, shown as "not yet written" pages.
  const missing = new Map();
  for (const n of v.library) for (const t of n.links) {
    const name = t.split('/').pop().replace(/\.md$/i, '').trim();
    if (!name || v.resolve(t)) continue;
    if (!missing.has(name)) missing.set(name, new Set());
    missing.get(name).add(n.title);
  }
  const gone = [...missing].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
  say(`Links to notes that don't exist yet: ${gone.length}${gone.length ? ` — ${gone.slice(0, 10).map(([t, from]) => `[[${t}]] (from ${[...from].slice(0, 2).join(', ')}${from.size > 2 ? ', …' : ''})`).join('; ')}${gone.length > 10 ? '; …' : ''}` : ''}. In a map note or a thread they show as pages not yet written; in a page they stay plain text.`);
  const callouts = (kind) => v.library.filter(n => new RegExp(`\\[!${kind}\\]`, 'i').test(n.body)).length;
  say(`Callouts: ${callouts('gap')} notes with a [!gap], ${callouts('contradiction')} with a [!contradiction].`);

  head(hasSettings ? `What the Reading Room makes of ${SETTINGS_FILE}` : 'What the Reading Room shows with no settings');
  say(v.settingsProblems.length ? `Problems (each was skipped; fix these first):\n${v.settingsProblems.map(p => `  - ${p}`).join('\n')}` : 'No problems.');
  const bs = books(v);
  say(`Books: ${bs.length ? bs.map(b => `${b.name} (${count(b.chapters.length, 'chapter')}, ${count(b.chapters.reduce((s, c) => s + c.pages.filter(p => p.note).length, 0), 'page')}${b.chapters.some(c => c.pages.some(p => !p.note)) ? `, ${b.chapters.reduce((s, c) => s + c.pages.filter(p => !p.note).length, 0)} links to notes not written yet` : ''})`).join('; ') : 'none'}`);
  if (!booksOf(v).length) say('  (no books: the cloud arranges pages by their links alone)');
  const pages = v.library.filter(n => isPage(v, n));
  const shelved = new Set(bs.flatMap(b => b.chapters.flatMap(c => c.pages.filter(p => p.note).map(p => p.note.title))));
  say(`Pages: ${pages.length}; ${pages.filter(n => shelved.has(n.title)).length} of them on a book's shelf.`);
  const lines = tally(pages.map(n => { const x = voiceOf(v, n); return `${x.key}: ${x.text}`; }));
  say(`Voice lines (${lines.size} different):`);
  for (const [t, c] of top(lines, 20)) say(`  ${String(c).padStart(4)}  ${t}`);
  const rooms = voices(v);
  say(`Voices with a room: ${rooms.length}${rooms.length ? ` — ${rooms.slice(0, 15).map(r => `${r.name} (${r.came.length + r.mentions.length})`).join(', ')}${rooms.length > 15 ? ', …' : ''}` : ''}`);
  const q = heldQuestions(v);
  const asked = v.library.filter(n => v.settings.questions.types.includes(n.type)).length;
  say(`Questions: ${q.total} held (${q.ripe.length} ripe to revisit, ${q.open.length} open, ${q.seeds.length} just planted); ${asked - q.total} settled.`);
  const today = pages.filter(n => !todayOf(v).types.length || todayOf(v).types.includes(n.type));
  say(`Today's page is drawn from ${today.length} pages.`);
  const threads = readingPaths(v);
  say(`Threads: ${threads.length}`);
  for (const t of threads) {
    const missing = t.notes.filter(x => !v.resolve(x));
    say(`  - ${t.id}: ${t.notes.length - missing.length} of ${t.notes.length} notes found${missing.length ? `; not found: ${missing.join(', ')}` : ''}`);
  }
  say(`Log entries: ${logEntries(v).length}`);

  console.log(out.join('\n'));
} finally {
  fs.rmSync(process.env.READING_ROOM_DATA, { recursive: true, force: true });
}
