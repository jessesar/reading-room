// Checks the sample vault's quotes against the Project Gutenberg texts they come from.
//
//   node tools/sample/check-quotes.mjs <texts-dir> [vault-dir]
//
// <texts-dir> holds the plain-text ebooks named as quotes.md lists them (pg64576.txt and so on),
// downloaded from gutenberg.org; they are not kept in the repo. Every quote in quotes.md must
// appear in its source, word for word: only whitespace and line breaks are normalised.
// With [vault-dir], every quotation in the vault's notes (a "> " block that isn't a callout)
// must also be one of the quotes in quotes.md, so nothing unchecked slips in.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [textsDir, vaultDir] = process.argv.slice(2);
if (!textsDir) { console.error('usage: node tools/sample/check-quotes.mjs <texts-dir> [vault-dir]'); process.exit(2); }

const norm = (s) => s.replace(/\s+/g, ' ').trim();

// quotes.md: a "## " section per work with a "Source: pgNNNN.txt" line; each "> " line is one quote.
const entries = [];
let source = null;
for (const line of fs.readFileSync(path.join(here, 'quotes.md'), 'utf8').split(/\r?\n/)) {
  if (line.startsWith('## ')) source = null;
  const s = !line.startsWith(">") && line.match(/\bSource:\s*(pg\d+\.txt)/);
  if (s) source = s[1];
  const q = line.match(/^>\s?(.*)$/);
  if (q && q[1].trim()) entries.push({ quote: norm(q[1]), source });
}

const texts = new Map();
const textOf = (file) => {
  if (!texts.has(file)) {
    try { texts.set(file, norm(fs.readFileSync(path.join(textsDir, file), 'utf8'))); } catch { texts.set(file, null); }
  }
  return texts.get(file);
};

let missing = 0;
for (const e of entries) {
  const text = e.source && textOf(e.source);
  if (!e.source) { console.log(`NO SOURCE  ${e.quote}`); missing++; }
  else if (text == null) { console.log(`NO TEXT    ${e.source} (for: ${e.quote.slice(0, 60)}…)`); missing++; }
  else if (!text.includes(e.quote)) { console.log(`NOT FOUND  ${e.source}: ${e.quote}`); missing++; }
}
const found = entries.length - missing;
console.log(`${found} of ${entries.length} quotes found in their sources (${entries.length ? Math.round((found / entries.length) * 100) : 0}%)`);

let stray = 0;
if (vaultDir) {
  const known = new Set(entries.map(e => e.quote));
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d =>
    d.name.startsWith('.') ? [] : d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith('.md') ? [path.join(dir, d.name)] : []);
  for (const file of walk(vaultDir)) {
    const blocks = [];
    let cur = null;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const q = line.match(/^>\s?(.*)$/);
      if (q) { if (!cur) { cur = []; blocks.push(cur); } cur.push(q[1]); } else cur = null;
    }
    for (const b of blocks) {
      if (/^\[!/.test(b[0].trim())) continue; // a callout, not a quotation
      const quote = norm(b.join(' '));
      if (quote && !known.has(quote)) { console.log(`UNLISTED   ${path.relative(vaultDir, file)}: ${quote}`); stray++; }
    }
  }
  console.log(stray ? `${stray} quotations in the vault aren't in quotes.md` : 'Every quotation in the vault is in quotes.md');
}
process.exit(missing || stray ? 1 : 0);
