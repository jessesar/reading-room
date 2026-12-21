// Voices: whose voice each page is in, as a short line ("From your own experience")
// and a colour family. Driven by two settings in reading-room.yaml.
//
// sources — how notes name the voices they come from
//
//   sources:
//     fields: [sources]          # frontmatter fields that list where a note comes from
//     speaker: speaker           # a field naming who speaks in a recording, or leave out
//     roleField: role            # a field on a voice's own note saying what they are
//     practitionerRoles: coach|therapist   # roles you have sessions with (a pattern)
//     skip: ^(own notes|me\b)    # names in sources that aren't voices (a pattern)
//     voiceTypes: [teacher]      # note types that are voices, each with a room
//     personTypes: [person]      # note types that are people in your life
//
// voices — a list of rules. Each note takes the first rule that matches it.
//
//   voices:
//     - when: { type: reflection }
//       key: own
//       text: From your own experience
//
//   when — every condition given must hold; leave `when` out to match every note.
//     type: idea                 the note's type, or a list: [idea, quote]
//     <field>: pattern           any other frontmatter field, matched as a pattern;
//                                a list field matches when any item does; a note
//                                without the field doesn't match
//     has: [teachers]            these placeholders have something in them
//     practitioner: true         the note is a voice whose role is a practitioner role
//     shelvedIn: { book: pattern, chapter: pattern }
//                                the note sits in a matching chapter of a matching book
//                                (book matches the book's name or its note's title)
//   key — the colour family: own, outside, session, question, craft or map.
//   text — the line, with placeholders in braces:
//     {people}         named voices that are practitioners or people (up to three)
//     {teachers}       named voices that aren't practitioners (up to three)
//     {practitioners}  named voices that are practitioners (up to three)
//     {speaker}        who speaks, from the speaker field
//     {role}           the note's role, from the role field
//     {title}          the note's title
//     {bookCount}      how many books, as a word: "four"
//     {A role}         any placeholder with "A" or "An" in front: "An editor"
//     {speaker|someone}  a placeholder with a fallback for when it is empty
//   text can also be a list of alternatives, tried in order; each is named by the
//   placeholders it needs, joined with "+", and "none" needs nothing:
//       text:
//         teachers+practitioners: "From {teachers}; and from your sessions with {practitioners}"
//         teachers: "From a teacher or tradition: {teachers}"
//         none: From a teacher or tradition
//     When no alternative fits, the rule is passed over.
//
// Patterns are regular expressions, matched anywhere and ignoring case: "walk"
// matches "Walking", "^reading$" matches only "reading". A note no rule matches is
// "A note" (or "One of the four books" for a book, "A working file" in the back room).
import { countWord, booksOf, isBook, fieldsOf, SOURCES_DEFAULTS } from './settings.js';
import { shelvesOf } from './library.js';

export const VOICE_KEYS = ['own', 'outside', 'session', 'question', 'craft', 'map'];


const PLACEHOLDERS = ['people', 'teachers', 'practitioners', 'speaker', 'role', 'title', 'bookCount'];
const LIMIT = 3; // names listed in one placeholder

const isMap = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const textList = (x) => (Array.isArray(x) ? x : [x]).filter(s => typeof s === 'string' && s.trim()).map(s => s.trim());

function pattern(src, what, report) {
  try { return new RegExp(String(src), 'i'); } catch { report(`"${what}" isn't a pattern I can read: ${src}`); return undefined; }
}

export function validateSources(value, report) {
  if (!isMap(value)) throw new Error('should have settings like "fields" and "voiceTypes"');
  const out = structuredClone(SOURCES_DEFAULTS);
  for (const [k, x] of Object.entries(value)) {
    switch (k) {
      case 'fields': case 'voiceTypes': case 'personTypes':
        if (!Array.isArray(x)) { report(`"${k}" should be a list, like [${k === 'fields' ? 'sources' : 'person'}]`); break; }
        out[k] = textList(x);
        break;
      case 'speaker': case 'roleField':
        if (x != null && (typeof x !== 'string' || !x.trim())) { report(`"${k}" should be the name of a field`); break; }
        out[k] = x ? x.trim() : null;
        break;
      case 'practitionerRoles': case 'skip': {
        if (x == null || x === '') { out[k] = null; break; }
        const re = pattern(x, k, report);
        if (re) out[k] = re;
        break;
      }
      default: report(`"${k}" isn't a setting here`);
    }
  }
  return out;
}

const describe = (rule) => {
  const t = isMap(rule?.when) ? rule.when.type : undefined;
  return t == null ? '' : ` (type: ${Array.isArray(t) ? t.join(', ') : t})`;
};

function compileTemplate(text, say) {
  for (const [, name] of text.matchAll(/\{([^}|]*)(?:\|[^}]*)?\}/g)) {
    const base = name.replace(/^an? /i, '');
    if (!PLACEHOLDERS.includes(base)) { say(`{${name}} isn't a placeholder; use ${PLACEHOLDERS.map(p => `{${p}}`).join(', ')}`); return false; }
  }
  return true;
}

function compileRule(rule, say) {
  if (!isMap(rule) || rule.key == null) { say('should have a "key" and a "text"'); return null; }
  if (!VOICE_KEYS.includes(rule.key)) { say(`"key" should be one of ${VOICE_KEYS.join(', ')}`); return null; }
  for (const k of Object.keys(rule)) if (!['when', 'key', 'text'].includes(k)) { say(`"${k}" isn't part of a rule; use when, key and text`); return null; }
  const when = { types: null, fields: [], has: [], practitioner: null, shelvedIn: null };
  if (rule.when != null) {
    if (!isMap(rule.when)) { say('"when" should be conditions, like { type: idea }'); return null; }
    for (const [k, x] of Object.entries(rule.when)) {
      if (k === 'type') {
        when.types = (Array.isArray(x) ? x : [x]).map(String);
      } else if (k === 'has') {
        when.has = Array.isArray(x) ? x.map(String) : [String(x)];
        const bad = when.has.find(h => !PLACEHOLDERS.includes(h));
        if (bad) { say(`"has" names ${bad}, which isn't a placeholder`); return null; }
      } else if (k === 'practitioner') {
        if (typeof x !== 'boolean') { say('"practitioner" should be true or false'); return null; }
        when.practitioner = x;
      } else if (k === 'shelvedIn') {
        if (!isMap(x)) { say('"shelvedIn" should be { book: pattern, chapter: pattern }'); return null; }
        const s = {};
        for (const part of ['book', 'chapter']) {
          if (x[part] == null) continue;
          s[part] = pattern(x[part], 'shelvedIn', say);
          if (!s[part]) return null;
        }
        when.shelvedIn = s;
      } else {
        // A list means any of its patterns: { status: [settled, answered] }.
        const list = Array.isArray(x) && x.length && x.every(s => typeof s === 'string' || typeof s === 'number');
        if (!list && (isMap(x) || Array.isArray(x) || x == null || typeof x === 'boolean')) { say(`"${k}" should be a pattern or a list of patterns, like ${k}: settled|answered`); return null; }
        const re = pattern(list ? x.map(s => `(?:${s})`).join('|') : x, k, say);
        if (!re) return null;
        when.fields.push([k, re]);
      }
    }
  }
  if (rule.text == null) { say('needs a "text"'); return null; }
  let texts;
  if (typeof rule.text === 'string' || typeof rule.text === 'number') {
    texts = [{ needs: [], text: String(rule.text) }];
  } else if (isMap(rule.text)) {
    texts = [];
    for (const [name, t] of Object.entries(rule.text)) {
      const needs = name === 'none' ? [] : name.split('+').map(s => s.trim());
      const bad = needs.find(h => !PLACEHOLDERS.includes(h));
      if (bad) { say(`the text "${name}" names ${bad}, which isn't a placeholder`); return null; }
      if (typeof t !== 'string') { say(`the text "${name}" should be text`); return null; }
      texts.push({ needs, text: t });
    }
  } else { say('"text" should be text, or alternatives by name'); return null; }
  if (!texts.every(t => compileTemplate(t.text, say))) return null;
  return { when, key: rule.key, texts };
}

export function validateVoices(value, report) {
  if (!Array.isArray(value)) throw new Error('should be a list of rules, each with "when", "key" and "text"');
  const rules = [];
  value.forEach((rule, i) => {
    const c = compileRule(rule, (msg) => report(`rule ${i + 1}${describe(rule)}: ${msg}`));
    if (c) rules.push(c);
  });
  return rules;
}

// ---------- reading a note ----------

export const sourcesOf = (v) => v?.settings?.sources || SOURCES_DEFAULTS;
const voicesOf = (v) => v?.settings?.voices || [];

const unbracket = (s) => String(s).replace(/\[\[|\]\]/g, '').trim();
const plainName = (s) => s.replace(/\s*\(.*\)\s*$/, '').trim();

export function rawSources(v, note) {
  return sourcesOf(v).fields.flatMap(f => { const x = note.fm[f]; return Array.isArray(x) ? x : x ? [x] : []; });
}

export function sourceNames(v, note) {
  const { skip } = sourcesOf(v);
  return rawSources(v, note).map(unbracket).filter(s => s && !(skip && skip.test(s)));
}

export function roleOf(v, n) {
  const field = sourcesOf(v).roleField;
  const r = field && n?.fm[field];
  return typeof r === 'string' ? plainName(r) : '';
}

export function isPractitioner(v, n) {
  const { voiceTypes, practitionerRoles } = sourcesOf(v);
  return !!n && !!practitionerRoles && voiceTypes.includes(n.type) && practitionerRoles.test(roleOf(v, n));
}

const list = (xs) => xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
const article = (w) => (/^[aeiou]/i.test(w) ? 'An' : 'A');

function placeholders(v, note) {
  const src = sourcesOf(v);
  const names = sourceNames(v, note);
  const practitioners = names.filter(n => isPractitioner(v, v.resolve(n)));
  const teachers = names.filter(n => !practitioners.includes(n));
  const people = names.filter(n => practitioners.includes(n) || src.personTypes.includes(v.resolve(n)?.type));
  const speaker = src.speaker && typeof note.fm[src.speaker] === 'string' ? plainName(note.fm[src.speaker]) : '';
  return {
    people: list(people.slice(0, LIMIT)), teachers: list(teachers.slice(0, LIMIT)), practitioners: list(practitioners.slice(0, LIMIT)),
    speaker, role: roleOf(v, note), title: note.title, bookCount: countWord(booksOf(v).length),
  };
}

function fill(text, values) {
  return text.replace(/\{([^}|]*)(?:\|([^}]*))?\}/g, (_, name, fallback) => {
    const a = name.match(/^(an?) (.*)$/i);
    const value = values[a ? a[2] : name] || fallback || '';
    return a && value ? `${article(value)} ${value}` : value;
  });
}

const fieldMatches = (x, re) => x != null && [].concat(x).some(item => item != null && re.test(String(item)));

function matches(v, note, when, values) {
  if (when.types && !(note.type != null && when.types.includes(note.type))) return false;
  // `status:` reads the field the settings name for status (see fields).
  const field = (f) => (f === 'status' ? fieldsOf(v).status : f);
  if (!when.fields.every(([f, re]) => fieldMatches(note.fm[field(f)], re))) return false;
  if (!when.has.every(h => values()[h])) return false;
  if (when.practitioner != null && isPractitioner(v, note) !== when.practitioner) return false;
  if (when.shelvedIn) {
    const { book, chapter } = when.shelvedIn;
    const on = shelvesOf(v, note.title).some(sh => (!book || book.test(sh.book.name) || book.test(sh.book.title)) && (!chapter || chapter.test(sh.chapter.title)));
    if (!on) return false;
  }
  return true;
}

export function voiceOf(v, note) {
  let cached;
  const values = () => (cached ??= placeholders(v, note));
  for (const rule of voicesOf(v)) {
    if (!matches(v, note, rule.when, values)) continue;
    const alt = rule.texts.find(t => t.needs.every(h => values()[h]));
    if (alt) return { key: rule.key, text: fill(alt.text, values()) };
  }
  if (isBook(v, note.title)) {
    const n = booksOf(v).length;
    return { key: 'map', text: n > 1 ? `One of the ${countWord(n)} books` : 'A map of your notes' };
  }
  return { key: 'map', text: note.backroom ? 'A working file' : 'A note' };
}
