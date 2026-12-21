// The librarian: one assistant that finds, explains and asks back.
// Runs on a local model through Ollama on this Mac. Reads the vault; never
// writes to it. Its index of the notes lives in DATA, not in the vault.
import fs from 'node:fs';
import path from 'node:path';
import { plain } from './vault.js';
import { voiceOf, heldQuestions, DATA } from './library.js';
import { wordsOf, librarianOf, isBook, isPage } from './settings.js';

export const OLLAMA = process.env.OLLAMA_HOST
  ? (/^https?:\/\//.test(process.env.OLLAMA_HOST) ? process.env.OLLAMA_HOST : `http://${process.env.OLLAMA_HOST}`)
  : 'http://127.0.0.1:11434';

// Hard rule: no requests leave the Mac. Refuse any Ollama that isn't local.
export function isLoopback(url) {
  try {
    const h = new URL(url).hostname.replace(/^\[|\]$/g, '');
    return h === 'localhost' || h === '::1' || /^127\./.test(h);
  } catch { return false; }
}
const LOCAL = isLoopback(OLLAMA);

// Best first. Any of these that is installed will do; READING_ROOM_MODEL wins.
const CHAT_MODELS = ['qwen3:30b-a3b-instruct-2507-q4_K_M', 'qwen3:30b-a3b', 'qwen3:30b', 'qwen3:14b', 'gemma3:27b', 'gemma3:12b', 'qwen3:8b', 'llama3.2'];
const EMBED_MODELS = ['bge-m3', 'nomic-embed-text', 'mxbai-embed-large'];

// The same options for warming and asking, or Ollama reloads the model.
const CHAT_OPTIONS = { num_ctx: 16384, temperature: 0.4 };

const INDEX_FILE = path.join(DATA, 'ask-index.json');

async function ollama(route, body, signal) {
  if (!LOCAL) throw new Error(`Ollama is not on this ${wordsOf(null).computer}; Reading Room only talks to a local model.`);
  const res = await fetch(OLLAMA + route, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
    : { signal });
  if (!res.ok) throw new Error(`Ollama ${route}: ${res.status} ${await res.text().catch(() => '')}`.trim());
  return res;
}

let installed = { at: 0, names: [] };
async function installedModels() {
  if (Date.now() - installed.at < 15000) return installed.names;
  try {
    const res = await ollama('/api/tags', null, AbortSignal.timeout(2000));
    const { models = [] } = await res.json();
    installed = { at: Date.now(), names: models.map(m => m.name) };
  } catch {
    installed = { at: Date.now(), names: null };
  }
  return installed.names;
}

const pick = (names, wanted) => {
  for (const w of wanted) {
    const hit = names.find(n => n === w || n === `${w}:latest`);
    if (hit) return hit;
  }
  return null;
};

export async function models() {
  const names = await installedModels();
  if (!names) return { running: false, chat: null, embed: null };
  const env = process.env.READING_ROOM_MODEL;
  return {
    running: true,
    chat: env && names.some(n => n === env || n === `${env}:latest`) ? env : pick(names, CHAT_MODELS),
    embed: pick(names, EMBED_MODELS),
  };
}

// ---------- the index: sections of notes, as vectors ----------

// Callout markers, table rules and long runs of punctuation out; the words in.
// (Table rules crash some embedding models.)
export function tidy(md) {
  return md
    .replace(/^>\s*\[![\w-]+\][^\n]*$/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/gm, '')
    .replace(/\s*\|\s*/g, ' ; ')
    .replace(/([^\p{L}\p{N}\s])\1{3,}/gu, '$1');
}

// Splits a note into sections at its headings, each at most ~1400 characters.
export function sectionsOf(note) {
  const out = [];
  let heading = '';
  let buf = [];
  const flush = () => {
    const text = plain(tidy(buf.join('\n'))).trim();
    buf = [];
    if (!text) return;
    for (let i = 0; i < text.length; i += 1300) {
      let piece = text.slice(i, i + 1400);
      if (i > 0) piece = '…' + piece;
      out.push({ heading, text: piece });
    }
  };
  for (const line of note.body.split(/\r?\n/)) {
    const h = line.match(/^#{2,4}\s+(.+?)\s*#*$/);
    if (h) { flush(); heading = plain(h[1]); continue; }
    buf.push(line);
  }
  flush();
  if (!out.length) out.push({ heading: '', text: note.subtitle || note.title });
  return out;
}

let index = null; // { embed, chunks: [{ rel, mtime, title, heading, text, vec }] }
let building = null;
let progress = { done: 0, total: 0 };

function loadIndex() {
  if (index) return index;
  try { index = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')); } catch { index = { embed: null, chunks: [] }; }
  return index;
}

function saveIndex() {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = INDEX_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(index));
  fs.renameSync(tmp, INDEX_FILE);
}

const round = (xs) => xs.map(x => Math.round(x * 1e4) / 1e4);

async function embed(model, inputs) {
  const res = await ollama('/api/embed', { model, input: inputs, truncate: true });
  return (await res.json()).embeddings;
}

// Brings the index up to date with the vault: re-reads only changed notes.
export function refreshIndex(v) {
  if (building) return building;
  building = (async () => {
    const { embed: model } = await models();
    if (!model) return loadIndex();
    const idx = loadIndex();
    if (idx.embed !== model) { idx.embed = model; idx.chunks = []; idx.notes = {}; }
    // A note counts as read only once all its sections are in.
    idx.notes = idx.notes || {};
    const have = new Map(Object.entries(idx.notes));
    const live = new Map(v.library.map(n => [n.rel, n]));
    const stale = v.library.filter(n => have.get(n.rel) !== n.mtime);
    const staleRels = new Set(stale.map(n => n.rel));
    idx.chunks = idx.chunks.filter(c => live.has(c.rel) && !staleRels.has(c.rel));
    for (const rel of Object.keys(idx.notes)) if (!live.has(rel) || staleRels.has(rel)) delete idx.notes[rel];
    const todo = [];
    for (const n of stale) for (const s of sectionsOf(n)) todo.push({ rel: n.rel, mtime: n.mtime, title: n.title, heading: s.heading, text: s.text });
    progress = { done: 0, total: todo.length };
    let since = 0;
    for (let i = 0; i < todo.length; i += 16) {
      const batch = todo.slice(i, i + 16);
      const input = (c) => `${c.title}${c.heading ? ' — ' + c.heading : ''}\n${c.text}`;
      let vecs = null;
      try { vecs = await embed(model, batch.map(input)); } catch { /* one at a time below */ }
      for (let j = 0; j < batch.length; j++) {
        const c = batch[j];
        let vec = vecs?.[j];
        // The embedding runner sometimes falls over on one input; try again,
        // then once more in a plainer form, then leave it to word search.
        for (let tries = 0; !vec && tries < 3; tries++) {
          if (tries) await new Promise(r => setTimeout(r, 800));
          const text = tries === 2 ? input(c).replace(/[^\p{L}\p{N}\s.,'’-]+/gu, ' ') : input(c);
          try { [vec] = await embed(model, [text]); } catch {}
        }
        if (vec) { c.vec = round(vec); idx.chunks.push(c); }
        else idx.chunks.push({ ...c, vec: null });
        const next = todo[i + j + 1];
        if (!next || next.rel !== c.rel) idx.notes[c.rel] = c.mtime;
      }
      progress.done += batch.length;
      if ((since += batch.length) >= 160) { saveIndex(); since = 0; }
    }
    if (todo.length || stale.length !== 0) saveIndex();
    return idx;
  })().finally(() => { building = null; });
  return building;
}

export function indexStatus() {
  const idx = loadIndex();
  return { chunks: idx.chunks.length, building: !!building, done: progress.done, total: progress.total };
}

// ---------- finding the pages a question is about ----------

const STOP = new Set('the a an and or of to in on at for with is are was were be been it this that what which who how why when where do does did i me my you your about from as by not no can could would should there their they them we our just into than then also some any all more most very wat wie hoe waarom waar wanneer de het een en of van in op voor met is zijn was waren dit dat die ik mij mijn je jij jouw over uit als door niet geen kan kun zou er hun ze we ons ook nog meer heel welke'.split(' '));

export function termsOf(q) {
  return [...new Set(String(q).toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}'’-]+/u).filter(w => w.length > 2 && !STOP.has(w)))];
}

function lexical(note, terms) {
  if (!terms.length) return 0;
  const title = note.title.toLowerCase();
  let s = 0;
  for (const t of terms) {
    if (title.includes(t)) s += 3;
    let at = 0, n = 0;
    while ((at = note.text.indexOf(t, at)) >= 0 && n < 6) { n++; at += t.length; }
    s += n * 0.5;
  }
  return s / terms.length;
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const norm = (a) => Math.sqrt(dot(a, a)) || 1;

// The pages most worth reading for a question: by meaning when the index is
// there, by words always. Returns [{ note, sections: [{heading, text}] }].
export async function retrieve(v, question, { limit = 7, exclude = null } = {}) {
  const terms = termsOf(question);
  const scores = new Map(); // rel -> { score, sections: Map(heading -> {heading,text,score}) }
  const add = (rel, score, sec) => {
    const e = scores.get(rel) || { score: 0, sections: [] };
    e.score = Math.max(e.score, score);
    if (sec) e.sections.push({ ...sec, score });
    scores.set(rel, e);
  };
  const byRel = new Map(v.library.map(n => [n.rel, n]));

  const idx = loadIndex();
  if (idx.embed && idx.chunks.length) {
    try {
      const [q] = await embed(idx.embed, [question]);
      const qn = norm(q);
      const ranked = idx.chunks
        .filter(c => c.vec && byRel.has(c.rel))
        .map(c => ({ c, s: dot(q, c.vec) / (qn * norm(c.vec)) }))
        .sort((a, b) => b.s - a.s)
        .slice(0, 40);
      for (const { c, s } of ranked) add(c.rel, s, { heading: c.heading, text: c.text });
    } catch { /* fall back to words */ }
  }

  // Words: titles named in the question count most.
  const lower = question.toLowerCase();
  for (const n of v.library) {
    if (isBook(v, n.title)) continue;
    let s = lexical(n, terms) * 0.08;
    if (n.title.length > 3 && lower.includes(n.title.toLowerCase())) s += 0.5;
    if (s > 0.02) add(n.rel, (scores.get(n.rel)?.score || 0) + s, null);
  }

  const picked = [...scores.entries()]
    .filter(([rel]) => rel !== exclude)
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, limit)
    .map(([rel, e]) => {
      const note = byRel.get(rel);
      let sections = e.sections.sort((a, b) => b.score - a.score).slice(0, 2);
      if (!sections.length) sections = sectionsOf(note).slice(0, 1);
      return { note, score: e.score, sections };
    });
  return picked;
}

// ---------- the prompt ----------

export const systemPrompt = (v) => {
  const { computer, tablet } = wordsOf(v);
  return `You are the librarian of the Reading Room: a quiet, private library made of one person's own notes, read on their ${tablet}. You are a small language model running on their own ${computer}. You can read the notes; you never change them. Speak to the reader as "you".

You are one assistant that adapts to what is asked:
- To find something: point to the pages that hold it and say in a line what each one holds.
- To understand or think something through: explain from the pages, connect them, notice where they agree or pull apart. You may end with one honest question back.
- When asked for questions or reflection: ask, briefly; don't lecture.

Rules:
- Work only from the pages given to you below. If they don't cover it, say so plainly. If you add anything from general knowledge, say that you are doing so.
- Every page you draw on, name as [[Exact Title]] the first time you use it, using only titles from the list, so the reader can open it.
- Keep voices apart. Each page says whose voice it is: ${librarianOf(v).voices}. Say whose view something is. ${librarianOf(v).apart}
- When the exact wording matters, quote a short phrase in quotation marks, exactly as written.
- Be calm and brief: a few short paragraphs at most. No headings, no lists unless listing pages, no praise, no exclamation marks.
- End on your last real point. Never add a closing line that sums up, reassures, gives advice nobody asked for, or tells the reader what they are "really" doing (lines like "So…", "Ultimately…", "You're not X, you're Y").
- Stay with the notes' own words. Don't reinterpret, intensify or diagnose: if a note says "planning how to fill it", don't turn that into "planning an escape". Don't tell the reader what they feel beyond what the pages say.
- Answer in the language of the question (Dutch or English).`;
};

function sourceBlock(v, { note, sections }) {
  const voice = voiceOf(v, note).text;
  const body = sections.map(s => (s.heading ? `§ ${s.heading}\n` : '') + s.text).join('\n\n');
  return `[[${note.title}]] (${note.type || 'note'}; voice: ${voice})\n${body}`;
}

export function openPageBlock(v, note) {
  const voice = voiceOf(v, note).text;
  let text = plain(tidy(note.body));
  if (text.length > 7000) text = text.slice(0, 7000) + ' …';
  return `[[${note.title}]] (${note.type || 'note'}; voice: ${voice})\n${text}`;
}

// Keep the reading short enough that the first words come quickly; the
// pages listed to the reader are exactly the pages the model was given.
export function fitSources(v, sources, page) {
  let budget = page ? 9000 : 13000;
  const out = [];
  for (const src of sources) {
    const len = sourceBlock(v, src).length;
    if (len > budget) {
      if (out.length) break;
      out.push({ ...src, sections: [{ heading: src.sections[0]?.heading || '', text: (src.sections[0]?.text || '').slice(0, budget) }] });
      break;
    }
    out.push(src);
    budget -= len;
  }
  return out;
}

export function buildMessages(v, { question, page, sources, history, focus = null }) {
  const parts = [];
  if (focus) parts.push(`THE READER WANTS A QUESTION. Work from [[${focus.title}]] only. Name the page as [[${focus.title}]], then quote one specific line from it, exactly, in quotation marks. Then ask one concrete, personal question that grows out of that line, in the line's own words, adding no judgement it doesn't make: about their week, their body, a person, a choice in front of them. Not an abstract or philosophical question. Two or three sentences in all, then stop.`);
  if (page) parts.push(`THE PAGE THE READER HAS OPEN NOW:\n${openPageBlock(v, page)}`);
  const blocks = sources.map(src => sourceBlock(v, src));
  if (blocks.length) parts.push(`OTHER PAGES THAT MAY BEAR ON THE QUESTION (most relevant first):\n\n${blocks.join('\n\n---\n\n')}`);
  else parts.push('No other pages were found for this question.');
  const msgs = [{ role: 'system', content: `${systemPrompt(v)}\n\n${parts.join('\n\n====\n\n')}` }];
  for (const m of (history || []).slice(-6)) {
    if ((m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') {
      msgs.push({ role: m.role, content: m.content.slice(0, 3000) });
    }
  }
  msgs.push({ role: 'user', content: question });
  return msgs;
}

// Loads the model into memory ahead of a question, so the first answer
// doesn't wait for it.
export async function warm() {
  const m = await models();
  if (!m.chat) return false;
  ollama('/api/generate', { model: m.chat, prompt: '', keep_alive: '30m', options: CHAT_OPTIONS }).then(r => r.text()).catch(() => {});
  if (m.embed) ollama('/api/embed', { model: m.embed, input: ['warm'], keep_alive: '30m' }).then(r => r.text()).catch(() => {});
  return true;
}

// Titles the answer named, kept only where a page by that name exists.
export function linkedTitles(v, text) {
  const out = [];
  for (const m of text.matchAll(/\[\[([^\]|#\n]+)(?:[#|][^\]\n]*)?\]\]/g)) {
    const n = v.resolve(m[1].trim());
    if (n && !n.backroom && !out.includes(n.title)) out.push(n.title);
  }
  return out;
}

// Some questions are about time or about questions, not about a topic:
// search alone finds the wrong pages for them, so lay the right ones on top.
const RECENT = /\b(lately|recent(ly)?|these days|this (week|month)|new(est)?|latest|laatst|onlangs|tegenwoordig|deze (week|maand)|nieuw(ste)?)\b/i;
const ASKING = /\b(ask me|stel me)\b|\b(a|one|een|één)\s+(\p{L}+\s+)?(question|vraag)\b/iu;

// A question to sit with grows out of one page, not a blend of seven.
// Without a topic, pick a page that is still open: a held question, or a
// page with a gap waiting to be written.
const GENERIC = new Set(['question', 'questions', 'tonight', 'today', 'one', 'give', 'sit', 'ask', 'vraag', 'vragen', 'stel', 'geef', 'vanavond', 'vandaag', 'een', 'me', 'something', 'iets', 'over', 'nadenken', 'think', 'reflect']);

function openPages(v) {
  const h = heldQuestions(v);
  const types = librarianOf(v).gapTypes;
  const gaps = v.library.filter(n => isPage(v, n) && (!types.length || types.includes(n.type)) && /\[!gap\]/i.test(n.body));
  return [...new Set([...h.ripe, ...h.open, ...gaps])];
}

export function withHints(v, question, sources, page, rand = Math.random) {
  if (ASKING.test(question)) {
    if (page) return { sources: sources.slice(0, 2), focus: page };
    const topical = termsOf(question).filter(t => !GENERIC.has(t)).length > 0;
    let one = topical ? sources[0]?.note : null;
    if (!one) {
      const pool = openPages(v);
      one = pool.length ? pool[Math.floor(rand() * pool.length)] : sources[0]?.note;
    }
    if (!one) return { sources, focus: null };
    return { sources: [{ note: one, sections: sectionsOf(one).slice(0, 4) }], focus: one };
  }
  if (RECENT.test(question)) {
    const recent = v.library.filter(n => isPage(v, n) && n !== page).sort((a, b) => b.mtime - a.mtime).slice(0, 5);
    const seen = new Set();
    const out = [];
    for (const n of recent) { seen.add(n.rel); out.push({ note: n, sections: sectionsOf(n).slice(0, 1) }); }
    for (const x of sources) if (!seen.has(x.note.rel)) { seen.add(x.note.rel); out.push(x); }
    return { sources: out.slice(0, 8), focus: null };
  }
  return { sources, focus: null };
}

// Streams an answer as NDJSON events: sources, text…, done (or error).
export async function ask(v, { question, pageTitle, history }, emit, signal) {
  const m = await models();
  if (!m.running) return emit({ t: 'error', kind: 'offline', message: `The local model isn’t running. Open the Ollama app on the ${wordsOf(v).computer}, then ask again.` });
  if (!m.chat) return emit({ t: 'error', kind: 'nomodel', message: 'Ollama is running, but no suitable model is installed yet.' });

  refreshIndex(v).catch(() => {}); // keep the index fresh; don't wait for it
  const page = pageTitle ? v.resolve(pageTitle) : null;
  const usePage = page && !page.backroom ? page : null;
  const prevQ = [...(history || [])].reverse().find(h => h.role === 'user')?.content || '';
  const query = prevQ && question.length < 80 ? `${prevQ}\n${question}` : question;
  let sources = await retrieve(v, usePage ? `${usePage.title}\n${query}` : query, { limit: usePage ? 6 : 7, exclude: usePage?.rel });
  const hinted = withHints(v, question, sources, usePage);
  sources = fitSources(v, hinted.sources, usePage);

  const voiceItem = (n) => ({ title: n.title, key: voiceOf(v, n).key, voice: voiceOf(v, n).text });
  emit({ t: 'sources', page: usePage ? voiceItem(usePage) : null, items: sources.map(s => voiceItem(s.note)), model: m.chat });

  const res = await ollama('/api/chat', {
    model: m.chat,
    messages: buildMessages(v, { question, page: usePage, sources, history, focus: hinted.focus }),
    stream: true,
    keep_alive: '30m',
    options: CHAT_OPTIONS,
  }, signal);

  let full = '';
  let thinking = false;
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.error) throw new Error(msg.error);
      let s = msg.message?.content || '';
      // Models that think out loud: keep the thinking out of the answer.
      if (s.includes('<think>')) { thinking = true; s = s.split('<think>')[0]; }
      if (thinking) {
        const end = s.indexOf('</think>');
        if (end < 0) continue;
        thinking = false; s = s.slice(end + 8);
      }
      if (s) { full += s; emit({ t: 'text', s }); }
    }
  }
  emit({ t: 'done', links: linkedTitles(v, full) });
}
