// HTML for each room. Server-rendered; app.js adds peek, swipe and progress.
import { esc, hrefFor, renderMarkdown } from './render.js';
import { countWord, booksOf, bookId, wordsOf, roomsOf, isBook, isPage, questionsOf, historyOf, DEFAULTS } from './settings.js';
import { sourcesOf } from './voices.js';
import { cloudGraph } from './cloud.js';
import { books, bookOf, contextOf, readingPaths, shelvesOf, voiceOf, neighboursOf, voices, voiceRoom, voiceNames, newOnShelves, heldQuestions, isPartlySettled, history, logEntries } from './library.js';

const booksHeading = (v) => { const n = booksOf(v).length; return n ? `The ${countWord(n)} ${n === 1 ? 'book' : 'books'}` : 'The books'; };
const cloth = (key) => `--cloth: var(--v-${key})`;

// The voice line, with each named voice a door to its room.
function voiceLine(v, note, voice) {
  let html = esc(voice.text);
  for (const name of voiceNames(v, note)) {
    const e = esc(name);
    const at = html.indexOf(e);
    if (at < 0) continue;
    html = html.slice(0, at) + `<a href="/voice/${encodeURIComponent(name)}">${e}</a>` + html.slice(at + e.length);
  }
  if (sourcesOf(v).voiceTypes.includes(note.type)) {
    html += ` <a class="voice-room" href="/voice/${encodeURIComponent(note.title)}">Everything with ${esc(note.title)}</a>`;
  }
  return html;
}
const withVia = (v, note, via) => hrefFor(note, undefined, v) + (via ? `?via=${encodeURIComponent(via)}` : '');

const ICON = {
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>',
  type: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19l5-13 5 13M5 14.5h6"/><path d="M14.5 19l3.2-8 3.3 8M15.7 16.3h4"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  contents: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h11M4 17h14"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 6l-6 6 6 6"/></svg>',
};

// The static demo (tools/export-demo.mjs) marks its vault with `demo`: one quiet
// line says what it is, and demo.js stands in for the server. Off everywhere else.
function demoParts(v, words) {
  const demo = v?.demo;
  if (!demo) return { banner: '', script: '' };
  const name = demo.name ? `, ‘${esc(demo.name)}’` : '';
  const links = [demo.home && `<a href="${esc(demo.home)}">How to set up yours</a>`, demo.repo && `<a href="${esc(demo.repo)}">The code</a>`].filter(Boolean);
  const more = links.length ? ` ${links.join(' · ')}` : '';
  return {
    banner: `<p class="demo-banner">A demo on an invented vault${name}. Your own runs on your ${esc(words.computer)}, reading your own notes.${more}</p>\n`,
    script: '<script src="/static/demo.js" defer></script>\n',
  };
}

export function layout({ v, title, body, bodyClass = '', home = false, head = '', scripts = '' }) {
  const words = wordsOf(v);
  const demo = demoParts(v, words);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<script>
(function(){var d=document.documentElement,t=localStorage.getItem('rr-theme')||'auto';
var n=t==='night'||(t==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches);
d.dataset.theme=n?'night':'day';d.dataset.themeChoice=t;
var s=localStorage.getItem('rr-size');if(s)d.style.setProperty('--size',s);
if(localStorage.getItem('rr-dock')==='1')d.classList.add('docked');})();
</script>
<link rel="stylesheet" href="/static/style.css">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/static/icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="Reading Room">
<meta name="theme-color" content="#E8EBE4" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#131A1D" media="(prefers-color-scheme: dark)">
${head}
</head>
<body class="${esc(bodyClass)}">
${demo.banner}<header class="bar">
  <div class="bar-left">
    <button class="tool" type="button" data-contents aria-label="Contents" aria-expanded="false">${ICON.contents}</button>
    ${home ? '' : '<a class="home" href="/">Reading Room</a>'}
  </div>
  <nav class="tools">
    <button class="tool ask-tool" type="button" data-ask aria-label="Ask the librarian" aria-expanded="false">Ask</button>
    <a class="tool" href="/search" aria-label="Search">${ICON.search}</a>
    <button class="tool" type="button" data-settings aria-label="Reading settings" aria-expanded="false">${ICON.type}</button>
  </nav>
  <div class="settings" hidden>
    <div class="row" role="group" aria-label="Light">
      <button type="button" data-theme-choice="day">Day</button>
      <button type="button" data-theme-choice="night">Night</button>
      <button type="button" data-theme-choice="auto">Follow the ${esc(words.tablet)}</button>
    </div>
    <div class="row" role="group" aria-label="Text size">
      <button type="button" data-size="-1" aria-label="Smaller text"><span class="a-small">A</span></button>
      <button type="button" data-size="0">Reset</button>
      <button type="button" data-size="1" aria-label="Larger text"><span class="a-large">A</span></button>
    </div>
  </div>
</header>
${body}
<div class="scrim" hidden></div>
<nav class="drawer" aria-hidden="true" aria-label="Contents">
  <div class="drawer-head">
    <a class="drawer-home" href="/">The lectern</a>
    <button type="button" class="drawer-close" aria-label="Close contents">${ICON.close}</button>
  </div>
  <div class="drawer-body"></div>
</nav>
<aside class="peek" aria-hidden="true" aria-label="Peek">
  <div class="peek-head">
    <button type="button" class="peek-back" aria-label="Back" hidden>${ICON.back}</button>
    <span class="peek-trail"></span>
    <button type="button" class="peek-close" aria-label="Close">${ICON.close}</button>
  </div>
  <div class="peek-body"></div>
</aside>
<aside class="ask" aria-hidden="true" aria-label="Ask the librarian">
  <div class="ask-head">
    <p class="ask-name">The librarian</p>
    <button type="button" class="ask-new" hidden>Start over</button>
    <button type="button" class="ask-close" aria-label="Close">${ICON.close}</button>
  </div>
  <div class="ask-body">
    <div class="ask-intro">
      <p>Ask me to find something, to think something through with you, or to ask you a question. I answer from your notes and point to the pages I read.</p>
      <p class="ask-fine">I’m a small model running on this ${esc(words.computer)}. Nothing you ask leaves it, and I never write in your notes.</p>
      <div class="ask-starts"></div>
    </div>
    <div class="ask-thread" aria-live="polite"></div>
  </div>
  <form class="ask-form">
    <p class="ask-about" hidden>About <i></i> <button type="button" aria-label="Ask about all your notes instead">all notes instead</button></p>
    <div class="ask-row">
      <textarea rows="1" name="q" placeholder="Ask about your notes" aria-label="Your question" enterkeyhint="send"></textarea>
      <button type="submit" class="ask-send">Ask</button>
    </div>
  </form>
</aside>
${demo.script}<script src="/static/app.js" defer></script>
${scripts}
</body>
</html>`;
}

// ---------- home: the lectern ----------

function closeness(f) {
  if (f < 0.08) return 'you had just begun';
  if (f < 0.4) return 'about a third of the way in';
  if (f < 0.65) return 'about halfway';
  return 'nearly at the end';
}

export function homePage(v, state, today, now = new Date()) {
  const date = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const parts = [`<main class="lectern">`, `<p class="date">${esc(date)}</p>`];

  if (today) {
    const voice = voiceOf(v, today);
    parts.push(`<section class="today" style="${cloth(voice.key)}">
  <span class="ribbon" aria-hidden="true"></span>
  <h2 class="quiet">Today’s page</h2>
  <a class="today-title" href="${esc(hrefFor(today, undefined, v))}">${esc(today.title)}</a>
  <p class="voice"><span class="swatch"></span>${esc(voice.text)}</p>
  ${today.subtitle ? `<p class="epigraph">${esc(today.subtitle)}</p>` : ''}
</section>`);
  }

  const last = state.last && v.resolve(state.last.title);
  if (last && (!today || last.title !== today.title || !state.last.done)) {
    const ctx = contextOf(v, state.last.via, last.title);
    let line;
    if (state.last.done && ctx?.next) {
      line = `You finished <a href="${esc(withVia(v, last, state.last.via))}">${esc(last.title)}</a>. Next ${ctx.kind === 'path' ? 'in the thread' : 'in the book'}: <a class="go" href="${esc(withVia(v, ctx.next.note, ctx.next.via))}">${esc(ctx.next.note.title)}</a>`;
    } else if (!state.last.done) {
      line = `You were reading <a class="go" href="${esc(withVia(v, last, state.last.via))}${state.last.via ? '&' : '?'}resume=1">${esc(last.title)}</a>, ${closeness(state.last.scroll || 0)}.`;
    }
    if (line) parts.push(`<section class="continue"><p>${line}</p></section>`);
  }

  if (!v.library.length) parts.push('<section class="empty-vault"><p class="lede">There are no notes in this vault yet. Write one in Obsidian and it appears here.</p></section>');

  // The shelf: a cloth spine for each book.
  const shelf = books(v);
  // More than four books, or a long name: narrower spines, one line of title each.
  const snug = shelf.length > 4 || shelf.some(b => b.name.length > 12);
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (shelf.length) parts.push(`<section class="shelf-wrap"><h2 class="quiet">${booksHeading(v)}</h2><div class="shelf${snug ? ' shelf-snug' : ''}">${shelf.map((b, i) => {
    const pages = b.chapters.reduce((n, c) => n + c.pages.filter(p => p.note).length, 0);
    return `<a class="spine" href="/book/${encodeURIComponent(b.title)}" style="--cloth:${b.cloth}; --tall:${[100, 92, 88, 96][i % 4]}%"${snug ? ` title="${esc(b.name)}: ${count(b.chapters.length, 'chapter')}, ${count(pages, 'page')}"` : ''}>
  <span class="spine-title">${esc(b.name)}</span>
  <span class="spine-foot">${count(b.chapters.length, 'chapter')}<br>${count(pages, 'page')}</span>
</a>`;
  }).join('')}</div></section>`);

  // New on the shelves: a number, and the newest few.
  const fresh = newOnShelves(v, state);
  if (v.library.length) parts.push(`<section class="fresh"><h2 class="quiet">New on the shelves</h2>${fresh.length ? `
  <a class="fresh-count" href="/new"><span class="num">${fresh.length}</span><span class="num-label">${fresh.length === 1 ? 'page' : 'pages'} added or changed in the last two weeks</span></a>
  <ul class="fresh-list">${fresh.slice(0, 3).map(({ note }) => `<li style="${cloth(voiceOf(v, note).key)}"><a href="${esc(hrefFor(note, undefined, v))}">${esc(note.title)}</a></li>`).join('')}</ul>` :
  '<p class="fresh-none">Nothing new since you last read.</p>'}<p class="more-all"><a href="/history">The whole history, day by day</a></p></section>`);

  // Threads: each a string of beads, one per page, in its voice colour.
  const paths = readingPaths(v);
  if (paths.length) {
    parts.push(`<section class="strands"><h2 class="quiet">Threads</h2><div class="strand-grid">${paths.map(p => {
      const notes = p.notes.map(t => v.resolve(t)).filter(Boolean);
      return `<a class="strand" href="/path/${encodeURIComponent(p.id)}" title="${esc(p.about || '')}">
  <span class="strand-title">${esc(p.title)}</span>
  <span class="strand-beads" aria-label="${notes.length} pages">${notes.map(n => `<i style="${cloth(voiceOf(v, n).key)}"></i>`).join('')}</span>
</a>`;
    }).join('')}</div></section>`);
  }

  // Voices: names sized by how much came through them.
  const vs = voices(v);
  if (vs.length) {
    const max = Math.max(...vs.map(r => r.came.length + r.mentions.length));
    const ordered = [...vs].sort((a, b) => a.name.localeCompare(b.name));
    parts.push(`<section class="voices-cloud"><h2 class="quiet">${esc(roomsOf(v).title)}</h2><p class="cloud">${ordered.map(r => {
      const weight = Math.sqrt((r.came.length + r.mentions.length) / max);
      const key = r.note ? voiceOf(v, r.note).key : 'outside';
      return `<a href="/voice/${encodeURIComponent(r.name)}" style="--w:${weight.toFixed(3)}; ${cloth(key)}">${esc(r.name)}</a>`;
    }).join(' ')}</p><p class="more-all"><a href="/voices">Who they are, and what came through each</a></p></section>`);
  }

  // Questions you're holding: the ripe ones, as index cards.
  const held = heldQuestions(v);
  const cards = (held.ripe.length ? held.ripe : held.open).slice(0, 3);
  if (cards.length) {
    parts.push(`<section class="cards"><h2 class="quiet">${esc(questionsOf(v).title)}</h2><div class="card-stack">${cards.map(n =>
      `<a class="card" href="${esc(hrefFor(n, undefined, v))}"><span class="card-title">${esc(n.title)}</span>${n.subtitle ? `<span class="card-sub">${esc(n.subtitle)}</span>` : ''}</a>`).join('')}</div>
  <p class="more-all"><a href="/questions">All ${held.total}${held.ripe.length ? `, ${held.ripe.length} ripe to revisit` : ''}</a></p></section>`);
  }

  const wander = v.library.some(n => isPage(v, n)) ? '<a class="wander-link" href="/wander">Open a page at random</a>' : '';
  parts.push(`<footer class="foot">${wander}<a class="wander-link" href="/cloud">Drift through the cloud</a><a class="wander-link" href="#" data-ask-open>Ask the librarian</a><span><a href="/backroom">The back room</a> holds the working files.</span></footer></main>`);
  return layout({ v, title: 'Reading Room', body: parts.join('\n'), bodyClass: 'is-home', home: true });
}

// ---------- a book ----------

export function bookPage(v, state, title) {
  // A book by its id (map note title or folder), or by the name on its spine.
  const named = () => booksOf(v).find(x => x.name.toLowerCase() === String(title).toLowerCase());
  const b = bookOf(v, title) || (named() && bookOf(v, bookId(named())));
  if (!b) return null;
  const env = { vault: v, title: b.title };
  let lastPart = null;
  const toc = b.chapters.map((c) => {
    let head = '';
    if (c.part && c.part !== lastPart) head = `<h2 class="part">${esc(c.part)}</h2>`;
    if (c.level === 2) lastPart = c.title; else lastPart = c.part;
    const via = `book:${b.title}:${c.index}`;
    const items = c.pages.map(p => {
      if (!p.note) return `<li class="unwritten"><span class="pt">${esc(p.title)}</span><span class="sub">Not written yet</span></li>`;
      const voice = voiceOf(v, p.note);
      const read = state.read[p.note.title] ? ' is-read' : '';
      return `<li class="${read}" style="${cloth(voice.key)}"><a href="${esc(withVia(v, p.note, via))}"><span class="pt">${esc(p.note.title)}</span>${p.note.subtitle ? `<span class="sub">${esc(p.note.subtitle)}</span>` : ''}</a></li>`;
    }).join('');
    const tag = c.level === 2 ? 'h2' : 'h3';
    return `${head}<section class="chapter" id="ch-${c.index}"><${tag} class="chapter-title">${esc(c.title)}</${tag}><ol class="pages">${items}</ol></section>`;
  }).join('\n');
  const body = `<main class="book" style="--cloth:${b.cloth}" data-book="${esc(b.title)}">
  <header class="cover"><p class="cover-kicker">The book of</p><h1>${esc(b.name)}</h1></header>
  ${b.intro ? `<div class="prose intro">${renderMarkdown(b.intro, env)}</div>` : ''}
  <nav class="toc">${toc}</nav>
</main>`;
  return layout({ v, title: `${b.name} · Reading Room`, body, bodyClass: 'is-book' });
}

// ---------- a page ----------

export function notePage(v, state, note, via, resume) {
  const env = { vault: v, title: note.title };
  const voice = voiceOf(v, note);
  let ctx = contextOf(v, via, note.title);
  const shelves = note.backroom ? [] : shelvesOf(v, note.title);
  if (!ctx && shelves.length) {
    // Opened directly: the page still sits where the books shelve it.
    via = `book:${shelves[0].book.title}:${shelves[0].chapter.index}`;
    ctx = contextOf(v, via, note.title);
  }
  const prose = renderMarkdown(note.body, env);

  const where = ctx
    ? `<p class="where"><a href="${esc(ctx.href)}">${esc(ctx.kind === 'book' ? `${ctx.label}, ${ctx.chapter}` : ctx.label)}</a> <span>page ${esc(ctx.position)}</span></p>`
    : '';

  let turn = '';
  if (ctx) {
    const prev = ctx.prev ? `<a class="turn-prev" rel="prev" href="${esc(withVia(v, ctx.prev.note, ctx.prev.via))}"><span class="turn-label">Previous</span><span class="turn-title">${esc(ctx.prev.note.title)}</span></a>` : '<span></span>';
    const next = ctx.next
      ? `<a class="turn-next" rel="next" href="${esc(withVia(v, ctx.next.note, ctx.next.via))}"><span class="turn-label">${ctx.nextChapter ? `Next chapter, ${esc(ctx.nextChapter)}` : 'Next'}</span><span class="turn-title">${esc(ctx.next.note.title)}</span></a>`
      : `<p class="turn-end">This is the last page of <a href="${esc(ctx.href)}">${esc(ctx.label)}</a>.</p>`;
    turn = `<nav class="turn">${prev}${next}</nav>`;
  }

  const mentions = v.backlinksOf(note.title).filter(n => !n.backroom && !isBook(v, n.title));
  const mentioned = mentions.length ? `<section class="mentioned"><h2>Mentioned in</h2><ul>${mentions.map(n => {
    const vo = voiceOf(v, n);
    return `<li style="${cloth(vo.key)}"><a class="wl" data-peek="${esc(n.title)}" href="${esc(hrefFor(n, undefined, v))}"><span class="pt">${esc(n.title)}</span>${n.subtitle ? `<span class="sub">${esc(n.subtitle)}</span>` : ''}</a></li>`;
  }).join('')}</ul></section>` : '';

  const shelved = shelves.length > 1 ? `<p class="shelved">Also shelved in ${shelves.slice(1).map(({ book, chapter }) =>
    `<a href="/book/${encodeURIComponent(book.title)}#ch-${chapter.index}">${esc(book.name)}, ${esc(chapter.title)}</a>`).join('; ')}.</p>` : '';

  // The pages around this one: a rail in the margin on wide screens, a short
  // list at the end on narrow ones.
  const hood = neighboursOf(v, note, via);
  let rail = '';
  let more = '';
  if (hood && hood.notes.length > 1) {
    const head = hood.href ? `<a href="${esc(hood.href)}">${esc(hood.label)}</a>` : esc(hood.label);
    const kicker = hood.book ? `<p class="rail-book">${esc(hood.book)}</p>` : '';
    const li = (n) => `<li style="${cloth(voiceOf(v, n).key)}"><a href="${esc(withVia(v, n, hood.via))}"${n.title === note.title ? ' aria-current="page"' : ''}>${esc(n.title)}</a></li>`;
    rail = `<nav class="rail" aria-label="Pages around this one">${kicker}<p class="rail-head">${head}</p><ul>${hood.notes.map(li).join('')}</ul></nav>`;
    const others = hood.notes.filter(n => n.title !== note.title);
    const shown = others.slice(0, 24);
    more = `<section class="more"><h2>${hood.book ? `More in ${head}` : head}</h2><ul class="thread-pages">${shown.map(li).join('')}</ul>${others.length > shown.length ? `<p class="more-all"><a href="#" data-contents-open>All ${others.length} in the contents</a></p>` : ''}</section>`;
  }

  const body = `${rail}<div class="thread" style="${cloth(voice.key)}" aria-hidden="true"></div>
<div class="progress" aria-hidden="true"><i></i></div>
<main class="page" style="${cloth(voice.key)}" data-title="${esc(note.title)}" data-via="${esc(via || '')}" data-track="${note.backroom ? '0' : '1'}" ${resume && state.last?.title === note.title ? `data-resume="${Number(state.last.scroll) || 0}"` : ''}>
  ${where}
  <h1>${esc(note.title)}</h1>
  <p class="voice"><span class="swatch"></span><span>${voiceLine(v, note, voice)}</span></p>
  <div class="prose">${prose}</div>
  <p class="fleuron" aria-hidden="true">❧</p>
  ${turn}
  ${more}
  ${mentioned}
  ${shelved}
</main>`;
  return layout({ v, title: `${note.title} · Reading Room`, body, bodyClass: 'is-page' });
}

// What the peek sheet shows: the whole page, ready to glance at.
export function peekFragment(v, note) {
  const voice = voiceOf(v, note);
  const href = hrefFor(note, undefined, v);
  return `<div class="peek-page" style="${cloth(voice.key)}">
  <p class="voice"><span class="swatch"></span><span>${voiceLine(v, note, voice)}</span></p>
  <h2 class="peek-title"><a href="${esc(href)}">${esc(note.title)}</a></h2>
  <div class="prose">${renderMarkdown(note.body, { vault: v, title: note.title })}</div>
  <p class="peek-open"><a href="${esc(href)}">Open this page</a></p>
</div>`;
}

// ---------- a reading path ----------

export function pathPage(v, state, p) {
  const notes = p.notes.map(t => ({ t, note: v.resolve(t) }));
  const via = 'path:' + p.id;
  const items = notes.map(({ t, note }) => {
    if (!note) return `<li class="unwritten"><span class="pt">${esc(t)}</span><span class="sub">Not written yet</span></li>`;
    const vo = voiceOf(v, note);
    return `<li class="${state.read[note.title] ? 'is-read' : ''}" style="${cloth(vo.key)}"><a href="${esc(withVia(v, note, via))}"><span class="pt">${esc(note.title)}</span><span class="pv">${esc(vo.text)}</span>${note.subtitle ? `<span class="sub">${esc(note.subtitle)}</span>` : ''}</a></li>`;
  }).join('');
  const body = `<main class="path-page">
  <p class="where"><a href="/">A thread</a> <span>Pages that belong together. Start anywhere.</span></p>
  <h1>${esc(p.title)}</h1>
  ${p.about ? `<p class="lede">${esc(p.about)}</p>` : ''}
  <ul class="pages">${items}</ul>
</main>`;
  return layout({ v, title: `${p.title} · Reading Room`, body, bodyClass: 'is-path' });
}

// ---------- search ----------

export function searchPage(v, q) {
  const query = (q || '').trim();
  let results = '';
  if (query) {
    const needle = query.toLowerCase();
    const inTitle = v.library.filter(n => n.title.toLowerCase().includes(needle));
    const titleSet = new Set(inTitle.map(n => n.title));
    const inText = v.library.filter(n => !titleSet.has(n.title) && n.text.includes(needle));
    const row = (n, snippet) => {
      const vo = voiceOf(v, n);
      return `<li style="${cloth(vo.key)}"><a href="${esc(hrefFor(n, undefined, v))}"><span class="pt">${esc(n.title)}</span><span class="sub">${snippet || esc(n.subtitle)}</span></a></li>`;
    };
    const snip = (n) => {
      const i = n.text.indexOf(needle);
      const from = Math.max(0, i - 70);
      const raw = n.text.slice(from, i + needle.length + 90);
      const plainSlice = raw; // already lowercase plain text
      const at = plainSlice.indexOf(needle);
      return (from > 0 ? '…' : '') + esc(plainSlice.slice(0, at)) + `<mark>${esc(plainSlice.slice(at, at + needle.length))}</mark>` + esc(plainSlice.slice(at + needle.length)) + '…';
    };
    results = (inTitle.length || inText.length)
      ? `${inTitle.length ? `<h2 class="quiet">Titles</h2><ul class="pages">${inTitle.map(n => row(n)).join('')}</ul>` : ''}
         ${inText.length ? `<h2 class="quiet">In the text</h2><ul class="pages">${inText.slice(0, 60).map(n => row(n, snip(n))).join('')}</ul>` : ''}`
      : `<p class="lede">No page mentions “${esc(query)}”. Try a shorter word, or a name.</p>`;
  }
  const body = `<main class="search">
  <form action="/search" method="get" role="search"><label for="q" class="quiet">Find a page</label>
  <input id="q" name="q" type="search" value="${esc(query)}" placeholder="A title, a name, a phrase" autocomplete="off" autocapitalize="off" ${query ? '' : 'autofocus'}></form>
  ${results}
</main>`;
  return layout({ v, title: 'Search · Reading Room', body, bodyClass: 'is-search' });
}

// ---------- the back room ----------

export function backroomPage(v) {
  const groups = new Map();
  for (const n of v.backroom) {
    const parts = n.rel.split('/');
    const g = parts.length === 1 ? 'At the root' : parts.slice(0, -1).join(' / ');
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(n);
  }
  const keys = [...groups.keys()].sort((a, b) => (a === 'At the root' ? -1 : b === 'At the root' ? 1 : a.localeCompare(b)));
  const problems = v.settingsProblems || [];
  const settingsNote = problems.length
    ? `<aside class="quiet settings-note"><p>Your reading-room.yaml has something I couldn’t use:</p><ul class="plain">${problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul></aside>\n  `
    : '';
  const body = `<main class="backroom">
  <h1>The back room</h1>
  <p class="lede">${esc(v?.settings?.backroom?.lede || DEFAULTS.backroom.lede)}</p>
  ${settingsNote}${keys.map(k => `<section><h2 class="quiet">${esc(k)}</h2><ul class="plain">${groups.get(k).map(n => `<li><a href="${esc(hrefFor(n, undefined, v))}">${esc(n.title)}</a></li>`).join('')}</ul></section>`).join('')}
</main>`;
  return layout({ v, title: 'The back room · Reading Room', body, bodyClass: 'is-backroom' });
}

// ---------- the door ----------

export function gatePage(wrong = false, v) {
  const computer = esc(wordsOf(v).computer);
  const body = `<main class="gate">
  <h1>Reading Room</h1>
  <p class="lede">This device hasn’t been here before. Enter the access code printed in the ${computer}’s terminal when Reading Room started.</p>
  <form action="/unlock" method="get">
    <label for="code" class="quiet">Access code</label>
    <input id="code" name="code" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="xxxx-xxxx" autofocus>
    <button type="submit">Come in</button>
  </form>
  ${wrong ? `<p class="error">That code doesn’t match. Check the terminal on the ${computer} and try again.</p>` : ''}
</main>`;
  return layout({ v, title: 'Reading Room', body, bodyClass: 'is-gate', home: true });
}

export function notFoundPage(what, v) {
  const body = `<main class="gate"><h1>No such page</h1><p class="lede">There is no page called “${esc(what)}” in the vault. It may have been renamed. <a href="/search?q=${encodeURIComponent(what)}">Search for it</a>, or go back to <a href="/">the lectern</a>.</p></main>`;
  return layout({ v, title: 'Not found · Reading Room', body, bodyClass: 'is-gate' });
}

// ---------- the contents drawer ----------

// The whole library as a quiet tree. The book and chapter you are in
// start open, and your page is marked.
export function contentsFragment(v, state, currentTitle, via) {
  const here = currentTitle ? v.resolve(currentTitle) : null;
  const ctxBook = via && via.startsWith('book:') ? via.slice(5, via.lastIndexOf(':')) : null;
  const ctxChapter = via && via.startsWith('book:') ? Number(via.slice(via.lastIndexOf(':') + 1)) : null;
  const ctxPath = via && via.startsWith('path:') ? via.slice(5) : null;
  const shelves = here && !ctxBook && !ctxPath ? shelvesOf(v, here.title) : [];
  const openBook = ctxBook || shelves[0]?.book.title || null;
  const openChapter = ctxBook ? ctxChapter : shelves[0]?.chapter.index ?? null;

  const pageLink = (n, via) => {
    const cur = here && n.title === here.title ? ' aria-current="page"' : '';
    const vo = voiceOf(v, n);
    return `<li style="${cloth(vo.key)}"${state.read[n.title] ? ' class="is-read"' : ''}><a href="${esc(withVia(v, n, via))}"${cur}>${esc(n.title)}</a></li>`;
  };

  const tree = books(v).map(b => {
    const bookOpen = b.title === openBook;
    const chapters = b.chapters.map(c => {
      const live = c.pages.filter(p => p.note);
      if (!live.length) return '';
      const open = bookOpen && c.index === openChapter;
      return `<details${open ? ' open' : ''}><summary>${esc(c.title)} <span class="count">${live.length}</span></summary><ul>${live.map(p => pageLink(p.note, `book:${b.title}:${c.index}`)).join('')}</ul></details>`;
    }).join('');
    return `<details class="book-node"${bookOpen ? ' open' : ''} style="--cloth:${b.cloth}"><summary><span class="band"></span>${esc(b.name)}</summary>
  <a class="book-open" href="/book/${encodeURIComponent(b.title)}">Open the book</a>${chapters}</details>`;
  }).join('');

  const paths = readingPaths(v).map(p => {
    const notes = p.notes.map(t => v.resolve(t)).filter(Boolean);
    return `<details${ctxPath === p.id ? ' open' : ''}><summary>${esc(p.title)} <span class="count">${notes.length}</span></summary><ul>${notes.map(n => pageLink(n, 'path:' + p.id)).join('')}</ul></details>`;
  }).join('');

  // Only what the vault has: no heading over an empty shelf, no door to an empty room.
  const ways = [
    heldQuestions(v).total ? `<li><a href="/questions">${esc(questionsOf(v).title)}</a></li>` : '',
    voices(v).length ? `<li><a href="/voices">${esc(roomsOf(v).title)}</a></li>` : '',
    '<li><a href="/new">New on the shelves</a></li><li><a href="/history">History</a></li><li><a href="/cloud">The cloud</a></li>',
    v.library.some(n => isPage(v, n)) ? '<li><a href="/wander">Open a page at random</a></li>' : '',
  ].join('');
  return `<form class="drawer-search" action="/search" method="get" role="search"><input name="q" type="search" placeholder="Find a page" aria-label="Find a page" autocomplete="off" autocapitalize="off"></form>
${tree ? `<h2 class="quiet">${booksHeading(v)}</h2>
<div class="tree">${tree}</div>
` : ''}${paths ? `<h2 class="quiet">Threads</h2>
<div class="tree">${paths}</div>
` : ''}<h2 class="quiet">Other ways in</h2>
<ul class="drawer-ways">${ways}</ul>
<p class="drawer-foot"><a href="/backroom">The back room</a></p>`;
}

// ---------- rooms: voices, new, questions ----------

const row = (v, n, extra = '') => {
  const vo = voiceOf(v, n);
  return `<li style="${cloth(vo.key)}"><a href="${esc(hrefFor(n, undefined, v))}"><span class="pt">${esc(n.title)}${extra}</span>${n.subtitle ? `<span class="sub">${esc(n.subtitle)}</span>` : ''}</a></li>`;
};

export function voiceRoomPage(v, name) {
  const r = voiceRoom(v, name);
  if (!r) return null;
  const vo = r.note ? voiceOf(v, r.note) : { key: 'outside', text: 'A voice in your notes' };
  // Their own words first (recordings), then what you made of them.
  const { order, title } = roomsOf(v);
  const came = [...r.came].sort((a, b) => (order.indexOf(a.type) + 1 || 99) - (order.indexOf(b.type) + 1 || 99) || a.title.localeCompare(b.title));
  const body = `<main class="room" style="${cloth(vo.key)}">
  <p class="where"><a href="/voices">${esc(title)}</a></p>
  <h1>${esc(r.name)}</h1>
  <p class="voice"><span class="swatch"></span><span>${esc(vo.text)}</span></p>
  ${r.note ? `<p class="lede">${r.note.subtitle ? esc(r.note.subtitle) + ' ' : ''}<a class="wl" data-peek="${esc(r.note.title)}" href="${esc(hrefFor(r.note, undefined, v))}">Read the page on ${esc(r.name)}</a></p>` : ''}
  ${came.length ? `<h2 class="quiet">Came through ${esc(r.name)}</h2><ul class="pages">${came.map(n => row(v, n, ` <span class="tag">${esc(voiceOf(v, n).text.replace(/[:,;].*$/, '').replace(/^./, c => c.toLowerCase()))}</span>`)).join('')}</ul>` : ''}
  ${r.mentions.length ? `<h2 class="quiet">Also mentions ${esc(r.name)}</h2><ul class="pages">${r.mentions.map(n => row(v, n)).join('')}</ul>` : ''}
</main>`;
  return layout({ v, title: `${r.name} · Reading Room`, body, bodyClass: 'is-room' });
}

export function voicesPage(v) {
  const all = voices(v);
  const { title, lede, groups, otherHeading } = roomsOf(v);
  const keyOf = (r) => (r.note ? voiceOf(v, r.note).key : 'outside');
  const list = (rs) => `<ul class="plain">${rs.map(r => `<li><a href="/voice/${encodeURIComponent(r.name)}">${esc(r.name)}</a> <span class="count">${r.came.length + r.mentions.length}</span></li>`).join('')}</ul>`;
  // Groups that name people take them first, wherever they sit; then the key groups, in order.
  const members = groups.map(() => []);
  const claimed = new Set();
  groups.forEach((g, i) => {
    const named = new Set((g.names || []).map(n => n.toLowerCase()));
    for (const r of all) if (!claimed.has(r) && named.has(r.name.toLowerCase())) { claimed.add(r); members[i].push(r); }
  });
  groups.forEach((g, i) => {
    if (!g.key) return;
    for (const r of all) if (!claimed.has(r) && keyOf(r) === g.key) { claimed.add(r); members[i].push(r); }
  });
  const sections = groups.map((g, i) => {
    const rs = all.filter(r => members[i].includes(r));
    return rs.length ? `<h2 class="quiet">${esc(g.heading)}</h2>${list(rs)}` : '';
  });
  const others = all.filter(r => !claimed.has(r));
  const body = `<main class="room">
  <h1>${esc(title)}</h1>
  <p class="lede">${esc(lede)}</p>
  ${sections.join('')}
  ${others.length ? `<h2 class="quiet">${esc(otherHeading)}</h2>${list(others)}` : all.length ? '' : '<p>No voices are named in your notes yet.</p>'}
</main>`;
  return layout({ v, title: `${title} · Reading Room`, body, bodyClass: 'is-room' });
}

export function newPage(v, state) {
  const fresh = newOnShelves(v, state);
  const day = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  let last = null;
  const items = fresh.map(({ note, changed }) => {
    const d = day(note.mtime);
    const head = d !== last ? `</ul><h2 class="quiet">${esc(d)}</h2><ul class="pages">` : '';
    last = d;
    return head + row(v, note, changed ? ' <span class="tag">changed since you read it</span>' : '');
  }).join('');
  const body = `<main class="room">
  <h1>New on the shelves</h1>
  <p class="lede">Pages added or changed in the last two weeks that you haven’t opened since. A page leaves this list once you open it. For everything, day by day, see <a href="/history">the history</a>.</p>
  ${fresh.length ? `<ul class="pages">${items}</ul>` : '<p>Nothing new since you last read. The shelves are as you left them.</p>'}
</main>`;
  return layout({ v, title: 'New · Reading Room', body, bodyClass: 'is-room' });
}

export function questionsPage(v) {
  const q = heldQuestions(v);
  const month = (m) => new Date(m + '-01T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const body = `<main class="room" style="${cloth('question')}">
  <h1>${esc(questionsOf(v).title)}</h1>
  <p class="lede">${esc(questionsOf(v).lede)}</p>
  ${q.ripe.length ? `<h2 class="quiet">Ripe to revisit</h2><ul class="pages">${q.ripe.map(n => row(v, n, ` <span class="tag">set for ${esc(month(q.reviewOf(n)))}</span>`)).join('')}</ul>` : ''}
  ${q.open.length ? `<h2 class="quiet">Still open</h2><ul class="pages">${q.open.map(n => row(v, n, isPartlySettled(v, n) ? ' <span class="tag">partly settled</span>' : '')).join('')}</ul>` : ''}
  ${q.seeds.length ? `<h2 class="quiet">Just planted</h2><ul class="pages">${q.seeds.map(n => row(v, n)).join('')}</ul>` : ''}${q.total ? '' : '\n  <p>No open questions in your notes right now.</p>'}
</main>`;
  return layout({ v, title: 'Questions · Reading Room', body, bodyClass: 'is-room' });
}

// Pages added per week, stacked by book: how the work moved between the
// areas over time. Server-drawn SVG; app.js adds the hover layer.
// One series per book, in shelf order (s1, s2, ...), then pages in no book (s0).
const seriesOf = (v) => [
  ...booksOf(v).map((b, i) => ({ key: bookId(b), label: b.name, cls: `s${i + 1}` })),
  { key: null, label: 'In no book', cls: 's0' },
];

const DAY = 864e5;
const dayKeyOf = (t) => new Date(t).toLocaleDateString('sv-SE');
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / DAY);
function quietSpan(days) {
  if (days >= 56) return { short: `${Math.round(days / 30)} mo`, long: `${['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][Math.round(days / 30)] || Math.round(days / 30)} months without new pages` };
  if (days >= 14) return { short: `${Math.round(days / 7)} wk`, long: `${['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'][Math.round(days / 7)] || Math.round(days / 7)} weeks without new pages` };
  return { short: `${days} d`, long: `${days} days without new pages` };
}

// Days when something happened: pages added (estimated) and sessions in
// the vault's log, oldest first. Counts are the distinct pages added or
// touched that day, by the book they sit in.
function activeDays(all, entries, SERIES) {
  const bookOf = new Map(all.map(e => [e.note.title, e.book]));
  const map = new Map();
  const day = (k, at) => {
    if (!map.has(k)) map.set(k, { key: k, at, counts: SERIES.map(() => 0), total: 0, added: [], sessions: [], seen: new Set() });
    return map.get(k);
  };
  const count = (d, note) => {
    if (d.seen.has(note.title)) return;
    d.seen.add(note.title);
    d.counts[SERIES.findIndex(s => s.key === (bookOf.get(note.title) ?? null))]++;
    d.total++;
  };
  for (const e of all) { const d = day(dayKeyOf(e.at), e.at); d.added.push(e.note); count(d, e.note); }
  for (const e of entries) { const d = day(e.date, Date.parse(e.date + 'T12:00:00')); d.sessions.push(e); for (const n of e.pages) count(d, n); }
  return [...map.values()].filter(d => d.total || d.sessions.length).sort((a, b) => a.key.localeCompare(b.key));
}

// A timeline of the days something happened. Quiet stretches are
// compressed to a small labelled break, so the busy days get the room.
function dayTimeline(days, SERIES, log) {
  if (!days.length) return '';
  const sorted = days.map(d => d.total).sort((a, b) => b - a);
  const capAt = sorted[1] ? Math.max(sorted[1] * 1.6, 8) : sorted[0];
  const capped = sorted[0] > capAt * 1.25;
  const max = capped ? capAt : sorted[0];
  const step = max > 60 ? 25 : max > 30 ? 10 : max > 12 ? 5 : 2;
  const top = Math.ceil(max / step) * step;

  // Horizontal layout in units: one per day, plus a break for quiet stretches.
  const BREAK = 1.6, SMALL = 0.35;
  let u = 0;
  const slots = days.map((d, i) => {
    let gap = null;
    if (i > 0) {
      const n = daysBetween(days[i - 1].key, d.key);
      if (n >= 7) { gap = { from: u, n }; u += BREAK; }
      else if (n > 1) u += SMALL;
    }
    const slot = { d, u, gap };
    u += 1;
    return slot;
  });
  const W = 720, H = 210, L = 28, R = 8, T = 14, B = 34;
  const unit = (W - L - R) / u;
  const bw = Math.max(3, Math.min(16, unit * 0.7));
  const y = (n) => T + (H - T - B) * (1 - Math.min(n, top) / top);
  const base = y(0);

  const grid = [];
  for (let n = 0; n <= top; n += step) grid.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(n)}" y2="${y(n)}"/><text class="tick" x="${L - 6}" y="${y(n) + 3.5}" text-anchor="end">${n}</text>`);

  const fmtDay = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  let lastMonth = null;
  const marks = [];
  const cols = slots.map(({ d, u: at, gap }) => {
    const x = L + at * unit + (unit - bw) / 2;
    if (gap) {
      const gx = L + gap.from * unit + (BREAK * unit) / 2;
      marks.push(`<path class="squiggle" d="M${gx - 5},${base} q2.5,-4 5,0 t5,0"/><text class="tick gap" x="${gx}" y="${base + 13}" text-anchor="middle">${esc(quietSpan(gap.n).short)}</text>`);
    }
    const m = d.key.slice(0, 7);
    if (m !== lastMonth) {
      marks.push(`<text class="tick month" x="${x}" y="${H - 4}">${new Date(d.at).toLocaleDateString('en-GB', { month: 'short' })}</text>`);
      lastMonth = m;
    }
    let acc = 0;
    const segs = [];
    const order = SERIES.map((s, k) => k).filter(k => d.counts[k]);
    order.forEach((k, j) => {
      const y0 = y(acc), y1 = y(acc + d.counts[k]);
      const gapPx = j > 0 ? 2 : 0;
      const h = Math.max(0, y0 - y1 - gapPx);
      const isTop = j === order.length - 1;
      const r = isTop ? Math.min(3, bw / 2, h) : 0;
      const x2 = x + bw;
      const path = r ? `M${x},${y1 + h}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x2 - r}Q${x2},${y1} ${x2},${y1 + r}V${y1 + h}Z` : `M${x},${y1}H${x2}V${y1 + h}H${x}Z`;
      segs.push(`<path class="${SERIES[k].cls}" d="${path}"/>`);
      acc += d.counts[k];
    });
    const brk = capped && d.total > top
      ? `<path class="break" d="M${x - 2},${T + 18} l${bw / 4 + 1},-4 l${bw / 4 + 1},4 l${bw / 4 + 1},-4 l${bw / 4 + 1},4"/><text class="tick over" x="${x + bw + 4}" y="${T + 8}">${d.total}</text>`
      : '';
    const tip = `${fmtDay(d.at)}: ${d.total} ${d.total === 1 ? 'page' : 'pages'}${d.sessions.length ? `, ${d.sessions.length} ${d.sessions.length === 1 ? log.noun : log.plural}` : ''}` + SERIES.map((s, k) => d.counts[k] ? `|${s.label} ${d.counts[k]}` : '').join('');
    return `<g class="col" data-tip="${esc(tip)}" data-day="${d.key}"><rect class="hit" x="${L + at * unit}" y="${T}" width="${unit}" height="${H - T - B}"/>${segs.join('')}${brk}</g>`;
  }).join('');

  const totals = SERIES.map((s, k) => days.reduce((n, d) => n + d.counts[k], 0));
  const legend = SERIES.map((s, k) => totals[k] ? `<li><i class="${s.cls}"></i>${esc(s.label)} <span class="count">${totals[k]}</span></li>` : '').join('');
  const table = `<details class="chart-table"><summary>As a table</summary><div class="table-wrap"><table><thead><tr><th>Day</th>${SERIES.map(s => `<th>${esc(s.label)}</th>`).join('')}<th>All</th></tr></thead><tbody>${[...days].reverse().map(d => `<tr><td>${esc(new Date(d.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</td>${d.counts.map(c => `<td>${c || ''}</td>`).join('')}<td>${d.total}</td></tr>`).join('')}</tbody></table></div></details>`;
  return `<figure class="chart">
  <figcaption class="quiet">The ${days.length} days something happened: pages added or worked on, by book. Quiet stretches are folded away.</figcaption>
  <ul class="legend">${legend}</ul>
  <div class="chart-box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pages added or worked on each active day, stacked by book">
    <defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" class="hatch-line"/></pattern></defs>
    ${grid.join('')}${cols}${marks.join('')}
  </svg><div class="chart-tip" hidden></div></div>
  ${table}
</figure>`;
}

// A day's mix of books, as one thin bar beside its heading.
function dayBar(d, SERIES) {
  const w = Math.min(10, 0.6 + Math.sqrt(d.total) * 1.1);
  return `<span class="daybar" style="width:${w.toFixed(2)}rem" aria-hidden="true">${SERIES.map((s, k) => d.counts[k] ? `<i class="${s.cls}" style="flex:${d.counts[k]}"></i>` : '').join('')}</span>`;
}

export function historyPage(v) {
  const all = history(v);
  const SERIES = seriesOf(v);
  const log = historyOf(v).log;
  const days = activeDays(all, logEntries(v), SERIES);
  const thisYear = new Date().getFullYear();
  const dayName = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(new Date(t).getFullYear() !== thisYear ? { year: 'numeric' } : {}) });
  const monthName = (t) => new Date(t).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const chip = (n) => `<a class="chip wl" data-peek="${esc(n.title)}" href="${esc(hrefFor(n, undefined, v))}" style="${cloth(voiceOf(v, n).key)}">${esc(n.title)}</a>`;
  const newest = [...days].reverse();
  let month = null;
  const html = newest.map((d, i) => {
    const m = monthName(d.at);
    const mh = m !== month ? `<h2 class="month">${esc(m)}</h2>` : '';
    month = m;
    const older = newest[i + 1];
    const n = older ? daysBetween(older.key, d.key) : 0;
    const quiet = n >= 7 ? `<p class="quiet-gap">${esc(quietSpan(n).long)}</p>` : '';
    const sessions = d.sessions.map(e => `<li class="session"><span class="session-title">${esc(e.title.replace(/^./, c => c.toUpperCase()))}</span>${e.pages.length ? `<span class="chips">${e.pages.map(chip).join('')}</span>` : ''}</li>`).join('');
    const added = [...d.added].sort((a, b) => a.title.localeCompare(b.title));
    return `${mh}<section class="day" id="d-${d.key}"><h3 class="day-head">${esc(dayName(d.at))} ${dayBar(d, SERIES)}<span class="count">${d.total} ${d.total === 1 ? 'page' : 'pages'}</span></h3>
  ${sessions ? `<ul class="sessions">${sessions}</ul>` : ''}
  ${added.length ? `${sessions ? '<p class="added-head">New pages</p>' : ''}<ul class="pages">${added.map(n => row(v, n)).join('')}</ul>` : ''}</section>${quiet}`;
  }).join('');
  const body = `<main class="room history">
  <h1>History</h1>
  <p class="lede">What happened in the vault, day by day: ${log ? `the ${log.plural} recorded in its log, and ` : ''}the pages added, as best the files can tell.</p>
  ${dayTimeline(days, SERIES, log || { noun: 'entry', plural: 'entries' })}
  ${html}${days.length ? '' : '<p>Nothing has happened in the vault yet.</p>'}
</main>`;
  return layout({ v, title: 'History · Reading Room', body, bodyClass: 'is-room is-history' });
}


// ---------- the cloud ----------

// Every page as a light in a dark field, linked as the notes link. Following a
// link in the page you are reading flies you through the cloud to it.
export function cloudPage(v) {
  if (!v.library.length) {
    const body = '<main class="room"><h1>The cloud</h1><p class="lede">Here every page becomes a light, linked as your notes link. There are no notes in this vault yet.</p></main>';
    return layout({ v, title: 'The cloud · Reading Room', body, bodyClass: 'is-room' });
  }
  const threads = cloudGraph(v).threads.length ? '\n      <button type="button" data-pop-open="threads" aria-expanded="false">Threads</button>' : '';
  const body = `<div class="cloud" aria-label="The cloud: every page as a light, linked as your notes link">
  <canvas class="cloud-canvas"></canvas>
  <div class="cloud-labels" aria-hidden="true"></div>
  <div class="cloud-veil" aria-hidden="true"></div>
  <div class="cloud-intro" aria-hidden="true"><p class="cloud-name">The cloud</p><p class="cloud-hint">Every page a light. Touch one to go there.</p></div>
  <div class="cloud-dock">
    <form class="cloud-seek" role="search" autocomplete="off">
      <input type="search" name="q" placeholder="Seek a page" aria-label="Seek a page" enterkeyhint="go">
      <ul class="cloud-found" hidden></ul>
    </form>
    <div class="cloud-tools">${threads}
      <button type="button" data-pop-open="time" aria-expanded="false">Time</button>
      <button type="button" data-sound aria-pressed="false">Sound</button>
    </div>
    <div class="cloud-pop" data-pop="threads" hidden>
      <p class="cloud-pop-head">Travel a thread, page by page. It drifts on by itself; stay as long as you like.</p>
      <ul class="cloud-threads"></ul>
    </div>
    <div class="cloud-pop cloud-time" data-pop="time" hidden>
      <p class="cloud-pop-head"><span class="ctime-date"></span> <span class="ctime-count"></span></p>
      <input type="range" min="0" step="0.25" aria-label="How the cloud looked on a given day">
      <button type="button" data-play>Watch it grow</button>
    </div>
  </div>
  <div class="cloud-journey" hidden>
    <p class="cj-title"></p>
    <p class="cj-step"></p>
    <div class="cj-bar" aria-hidden="true"><i></i></div>
    <div class="cj-buttons">
      <button type="button" data-j="prev" aria-label="Previous page in the thread">‹</button>
      <button type="button" data-j="pause">Stay here</button>
      <button type="button" data-j="next" aria-label="Next page in the thread">›</button>
      <button type="button" data-j="end">End</button>
    </div>
  </div>
  <p class="cloud-trail" aria-live="polite"></p>
  <aside class="cloud-panel" aria-hidden="true" aria-label="The page you are at">
    <button type="button" class="cloud-panel-close" aria-label="Close the page">${ICON.close}</button>
    <div class="cloud-panel-body"></div>
  </aside>
</div>`;
  return layout({
    v,
    title: 'The cloud · Reading Room',
    body,
    bodyClass: 'is-cloud',
    head: '<script type="importmap">{"imports":{"three":"/static/three/build/three.module.js","three/addons/":"/static/three/addons/"}}</script>',
    scripts: '<script type="module" src="/static/cloud.js"></script>',
  });
}
