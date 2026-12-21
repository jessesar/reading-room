// Markdown to reading HTML. Wikilinks become peek links, callouts become
// gentle notes, and the vault's machinery stays out of sight.
import MarkdownIt from 'markdown-it';
import { parseWikilink } from './vault.js';
import { isBook } from './settings.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function slug(s) {
  return String(s).toLowerCase().normalize('NFC')
    .replace(/[*_`[\]]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim().replace(/\s+/g, '-');
}

// Where a note lives in the app. The notes named in the `books` setting open
// as books; without the vault (v), every note is a page.
export function hrefFor(note, heading, v) {
  const base = isBook(v, note.title) ? '/book/' : '/p/';
  return base + encodeURIComponent(note.title) + (heading ? '#' + slug(heading) : '');
}

const CALLOUT_RE = /^\[!([A-Za-z-]+)\][+-]?[ \t]*([^\n]*)(?:\n|$)/;

function calloutRule(state) {
  const t = state.tokens;
  for (let i = 0; i < t.length; i++) {
    if (t[i].type !== 'blockquote_open') continue;
    if (t[i + 1]?.type !== 'paragraph_open' || t[i + 2]?.type !== 'inline') continue;
    const m = t[i + 2].content.match(CALLOUT_RE);
    if (!m) continue;
    const kind = m[1].toLowerCase();
    let title = m[2].trim();
    if (/hand-authored/i.test(title)) title = ''; // vault machinery, not reading matter
    t[i].meta = { callout: kind, title };
    t[i + 2].content = t[i + 2].content.slice(m[0].length);
    if (!t[i + 2].content.trim()) { t[i + 1].hidden = true; t[i + 3].hidden = true; }
    for (let j = i + 1, depth = 0; j < t.length; j++) {
      if (t[j].type === 'blockquote_open') depth++;
      if (t[j].type === 'blockquote_close') {
        if (depth === 0) { t[j].meta = { callout: kind }; break; }
        depth--;
      }
    }
  }
}

function wikilinkRule(state, silent) {
  const src = state.src;
  let pos = state.pos;
  if (src.charCodeAt(pos) === 0x21 /* ! */) pos++;
  if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;
  const end = src.indexOf(']]', pos + 2);
  if (end < 0) return false;
  const inner = src.slice(pos + 2, end);
  if (!inner || inner.includes('\n') || inner.includes('[[')) return false;
  if (!silent) {
    const tok = state.push('wikilink', '', 0);
    tok.meta = parseWikilink(inner);
  }
  state.pos = end + 2;
  return true;
}

const CALLOUT_LABEL = {
  gap: 'Not yet written — yours to fill',
  contradiction: 'Another note sees this differently',
};

export function makeRenderer() {
  const md = new MarkdownIt({ html: false, linkify: false, typographer: true, breaks: true });
  md.inline.ruler.before('link', 'wikilink', wikilinkRule);
  md.core.ruler.after('block', 'callouts', calloutRule);

  md.renderer.rules.wikilink = (tokens, idx, _o, env) => {
    const { target, heading, alias } = tokens[idx].meta;
    const text = alias || (heading ? `${target} › ${heading}` : target);
    const note = env.vault.resolve(target);
    if (!note) return `<span class="dead">${esc(text)}</span>`;
    if (note.title === env.title && heading) {
      return `<a href="#${esc(slug(heading))}">${esc(text)}</a>`;
    }
    return `<a class="wl" href="${esc(hrefFor(note, heading, env.vault))}" data-peek="${esc(note.title)}">${esc(text)}</a>`;
  };

  md.renderer.rules.blockquote_open = (tokens, idx, _o, env) => {
    const meta = tokens[idx].meta;
    if (!meta?.callout) return '<blockquote>\n';
    const label = CALLOUT_LABEL[meta.callout];
    let head = '';
    if (label) head += `<p class="callout-label">${esc(label)}</p>`;
    if (meta.title) head += `<p class="callout-title">${md.renderInline(meta.title, env)}</p>`;
    return `<aside class="callout callout-${esc(meta.callout)}">${head}\n`;
  };
  md.renderer.rules.blockquote_close = (tokens, idx) =>
    tokens[idx].meta?.callout ? '</aside>\n' : '</blockquote>\n';

  md.renderer.rules.heading_open = (tokens, idx, opts, _env, self) => {
    const inline = tokens[idx + 1];
    const id = slug(inline.children ? inline.children.map(c => c.type === 'wikilink' ? (c.meta.alias || c.meta.target) : c.content).join('') : inline.content);
    tokens[idx].attrSet('id', id);
    return self.renderToken(tokens, idx, opts);
  };

  // Plain markdown links to .md files resolve like wikilinks.
  const defaultLinkOpen = md.renderer.rules.link_open || ((t, i, o, _e, self) => self.renderToken(t, i, o));
  md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
    const tok = tokens[idx];
    const href = tok.attrGet('href') || '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      tok.attrSet('target', '_blank');
      tok.attrSet('rel', 'noopener noreferrer');
    } else if (/\.md(#.*)?$/i.test(decodeURIComponent(href))) {
      const [file, hash] = decodeURIComponent(href).split('#');
      const note = env.vault.resolve(file);
      if (note) {
        tok.attrSet('href', hrefFor(note, hash, env.vault));
        tok.attrSet('class', 'wl');
        tok.attrSet('data-peek', note.title);
      }
    }
    return defaultLinkOpen(tokens, idx, opts, env, self);
  };

  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';

  // Images in the vault aren't served in v0; show their alt text quietly.
  md.renderer.rules.image = (tokens, idx) => `<span class="dead">${esc(tokens[idx].content)}</span>`;

  const render = (src, env) => md.render(src, env);
  const renderInline = (src, env) => md.renderInline(src, env);
  return { render, renderInline };
}

const R = makeRenderer();
export const renderMarkdown = (src, env) => R.render(src, env);
export const renderInline = (src, env) => R.renderInline(src, env);
