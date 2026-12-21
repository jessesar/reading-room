// Reading Room: a calm local reader for an Obsidian vault.
// Reads the vault live, never writes to it, makes no outside requests.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { vault, VAULT } from './vault.js';
import { resolveVault, noVaultMessage } from './paths.js';
import { loadSettings, wordsOf, fillScript, isBook, isPage } from './settings.js';
import { readState, updateState, todaysPage, pathOf, DATA } from './library.js';
import { homePage, bookPage, notePage, peekFragment, contentsFragment, voiceRoomPage, voicesPage, newPage, cloudPage, questionsPage, historyPage, pathPage, searchPage, backroomPage, gatePage, notFoundPage } from './pages.js';
import { loadConfig, isLocal, hasDevice, codeMatches, deviceCookie } from './auth.js';
import { ask, models, refreshIndex, indexStatus, warm } from './ask.js';
import { cloudGraph } from './cloud.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 4747;
const HOST = process.env.HOST || '0.0.0.0';

const STATIC = {
  '/static/style.css': [path.join(ROOT, 'public/style.css'), 'text/css; charset=utf-8'],
  '/static/app.js': [path.join(ROOT, 'public/app.js'), 'text/javascript; charset=utf-8'],
  '/static/icon.png': [path.join(ROOT, 'public/icon.png'), 'image/png'],
  '/static/cloud.js': [path.join(ROOT, 'public/cloud.js'), 'text/javascript; charset=utf-8'],
};
// three.js, served from the app's own node_modules: the cloud needs nothing from outside.
const THREE_DIRS = {
  '/static/three/build/': path.join(ROOT, 'node_modules/three/build'),
  '/static/three/addons/': path.join(ROOT, 'node_modules/three/examples/jsm'),
};
const FONT_DIR = path.join(ROOT, 'node_modules/@fontsource-variable/literata/files');

const send = (res, status, body, type = 'text/html; charset=utf-8', extra = {}) => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...extra });
  res.end(body);
};

function serveStatic(res, file, type, cache = 'no-cache', fill = null) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    if (fill) buf = Buffer.from(fill(buf.toString('utf8')));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
    res.end(buf);
  });
}

function readBody(req, limit = 16384) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > limit) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', () => resolve(''));
  });
}

if (!VAULT) {
  const found = resolveVault();
  console.error(noVaultMessage(found));
  process.exit(1);
}

const cfg = loadConfig();

async function handle(req, res) {
  const url = new URL(req.url, 'http://local');
  const p = decodeURIComponent(url.pathname);

  // Static assets hold nothing personal.
  if (p === '/static/app.js') {
    // The page script says "the computer" in one message; fill in your word for it.
    return serveStatic(res, ...STATIC[p], 'no-cache', (t) => fillScript(t, wordsOf(vault()).computer));
  }
  if (STATIC[p]) return serveStatic(res, ...STATIC[p]);
  if (p.startsWith('/static/fonts/')) {
    const name = path.basename(p);
    if (!/^literata-[\w-]+\.woff2$/.test(name)) return send(res, 404, 'Not found', 'text/plain');
    return serveStatic(res, path.join(FONT_DIR, name), 'font/woff2', 'public, max-age=31536000, immutable');
  }
  for (const [prefix, dir] of Object.entries(THREE_DIRS)) {
    if (!p.startsWith(prefix)) continue;
    const file = path.resolve(dir, p.slice(prefix.length));
    if (!file.startsWith(dir + path.sep) || !file.endsWith('.js')) return send(res, 404, 'Not found', 'text/plain');
    return serveStatic(res, file, 'text/javascript; charset=utf-8', 'public, max-age=86400');
  }
  if (p === '/favicon.ico') return serveStatic(res, STATIC['/static/icon.png'][0], 'image/png');
  if (p === '/manifest.webmanifest') {
    return send(res, 200, JSON.stringify({
      name: 'Reading Room', short_name: 'Reading Room', start_url: '/', display: 'standalone',
      background_color: '#E8EBE4', theme_color: '#E8EBE4',
      icons: [{ src: '/static/icon.png', sizes: '512x512', type: 'image/png' }],
    }), 'application/manifest+json');
  }

  // The door.
  if (p === '/unlock') {
    if (codeMatches(url.searchParams.get('code'), cfg)) {
      return send(res, 303, '', 'text/plain', { Location: '/', 'Set-Cookie': deviceCookie(cfg) });
    }
    await new Promise(r => setTimeout(r, 800)); // slow down guessing
    return send(res, 401, gatePage(true, vault()));
  }
  if (!isLocal(req) && !hasDevice(req, cfg)) {
    if (url.searchParams.has('code') && codeMatches(url.searchParams.get('code'), cfg)) {
      url.searchParams.delete('code');
      return send(res, 303, '', 'text/plain', { Location: url.pathname + url.search, 'Set-Cookie': deviceCookie(cfg) });
    }
    if (p.startsWith('/api/')) return send(res, 401, '{}', 'application/json');
    return send(res, 401, gatePage(false, vault()));
  }

  const v = vault();

  if (p === '/') {
    const state = readState();
    const { note, changed } = todaysPage(v, state);
    if (changed) updateState(s => { s.today = state.today; });
    return send(res, 200, homePage(v, state, note));
  }

  if (p.startsWith('/book/')) {
    const html = bookPage(v, readState(), p.slice(6));
    return html ? send(res, 200, html) : send(res, 404, notFoundPage(p.slice(6), v));
  }

  if (p.startsWith('/p/')) {
    const note = v.resolve(p.slice(3));
    if (!note) return send(res, 404, notFoundPage(p.slice(3), v));
    if (isBook(v, note.title) && bookPage(v, readState(), note.title)) {
      return send(res, 302, '', 'text/plain', { Location: `/book/${encodeURIComponent(note.title)}` });
    }
    const via = url.searchParams.get('via') || '';
    const resume = url.searchParams.has('resume');
    let state = readState();
    if (!note.backroom) {
      state = updateState(s => {
        s.opened[note.title] = Date.now();
        if (!resume || s.last?.title !== note.title) s.last = { title: note.title, via, scroll: 0, done: false, at: Date.now() };
      });
    }
    return send(res, 200, notePage(v, state, note, via, resume));
  }

  if (p.startsWith('/path/')) {
    const rp = pathOf(v, p.slice(6));
    return rp ? send(res, 200, pathPage(v, readState(), rp)) : send(res, 404, notFoundPage(p.slice(6), v));
  }

  if (p === '/wander') {
    // Somewhere else: any page in the library except the books themselves.
    const pool = v.library.filter(n => isPage(v, n));
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return send(res, 302, '', 'text/plain', { Location: pick ? `/p/${encodeURIComponent(pick.title)}` : '/' });
  }

  if (p.startsWith('/voice/')) {
    const html = voiceRoomPage(v, p.slice(7));
    return html ? send(res, 200, html) : send(res, 404, notFoundPage(p.slice(7), v));
  }
  if (p === '/voices') return send(res, 200, voicesPage(v));
  if (p === '/new') return send(res, 200, newPage(v, readState()));
  if (p === '/questions') return send(res, 200, questionsPage(v));
  if (p === '/history') return send(res, 200, historyPage(v));
  if (p === '/cloud') return send(res, 200, cloudPage(v));
  if (p === '/api/cloud') {
    const g = cloudGraph(v);
    const read = readState().read || {};
    return send(res, 200, JSON.stringify({ ...g, nodes: g.nodes.map(n => ({ ...n, r: read[n.t] ? 1 : 0 })) }), 'application/json');
  }

  if (p === '/search') return send(res, 200, searchPage(v, url.searchParams.get('q')));
  if (p === '/backroom') return send(res, 200, backroomPage(v));

  if (p === '/api/peek') {
    const note = v.resolve(url.searchParams.get('t') || '');
    if (!note) return send(res, 404, JSON.stringify({ error: 'No such page' }), 'application/json');
    return send(res, 200, JSON.stringify({ title: note.title, html: peekFragment(v, note) }), 'application/json');
  }

  if (p === '/api/contents') {
    const html = contentsFragment(v, readState(), url.searchParams.get('t') || '', url.searchParams.get('via') || '');
    return send(res, 200, JSON.stringify({ html }), 'application/json');
  }

  if (p === '/api/ask/warm' && req.method === 'POST') {
    return send(res, 200, JSON.stringify({ ok: await warm() }), 'application/json');
  }

  if (p === '/api/ask/status') {
    const m = await models();
    return send(res, 200, JSON.stringify({ ...m, index: indexStatus() }), 'application/json');
  }

  if (p === '/api/ask' && req.method === 'POST') {
    let msg;
    try { msg = JSON.parse(await readBody(req, 65536)); } catch { return send(res, 400, '{}', 'application/json'); }
    const question = String(msg.question || '').trim().slice(0, 2000);
    if (!question) return send(res, 400, '{}', 'application/json');
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    const ctrl = new AbortController();
    res.on('close', () => ctrl.abort());
    const emit = (e) => { if (!res.writableEnded) res.write(JSON.stringify(e) + '\n'); };
    try {
      await ask(v, { question, pageTitle: String(msg.page || ''), history: Array.isArray(msg.history) ? msg.history : [] }, emit, ctrl.signal);
    } catch (err) {
      if (!ctrl.signal.aborted) {
        console.error('ask:', err.message);
        emit({ t: 'error', kind: 'failed', message: 'The local model stopped before it finished. Try asking again.' });
      }
    }
    return res.end();
  }

  if (p === '/api/progress' && req.method === 'POST') {
    let msg;
    try { msg = JSON.parse(await readBody(req)); } catch { return send(res, 400, '{}', 'application/json'); }
    const note = v.resolve(String(msg.title || ''));
    if (!note || note.backroom) return send(res, 404, '{}', 'application/json');
    const scroll = Math.min(1, Math.max(0, Number(msg.scroll) || 0));
    updateState(s => {
      if (msg.done) s.read[note.title] = s.read[note.title] || Date.now();
      if (!s.last || s.last.title === note.title) {
        s.last = { title: note.title, via: String(msg.via || ''), scroll, done: !!msg.done || !!s.read[note.title] && scroll > 0.9, at: Date.now() };
      }
    });
    return send(res, 204, '');
  }

  return send(res, 404, notFoundPage(p, v));
}

function lanAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push({ name, address: a.address });
    }
  }
  out.sort((a, b) => (a.name === 'en0' ? -1 : b.name === 'en0' ? 1 : 0));
  return out;
}

function bonjourName() {
  if (process.platform !== 'darwin') return null;
  try { return execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8' }).trim() + '.local'; } catch { return null; }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    let computer = wordsOf(null).computer;
    try { computer = wordsOf(vault()).computer; } catch {}
    if (!res.headersSent) send(res, 500, `Something went wrong reading the vault. The terminal on the ${computer} shows the error.`, 'text/plain; charset=utf-8');
    else res.end();
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is already in use. Reading Room may already be running.\n  To use another port: PORT=4748 npm start\n`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, async () => {
  const lan = lanAddresses();
  const bonjour = bonjourName();
  const code = cfg.code;
  const { computer, tablet } = loadSettings(VAULT).settings.words;
  // Bound to this computer only: no other device can reach it, so no address or code for one.
  const localOnly = /^(127\.\d+\.\d+\.\d+|localhost|::1|\[::1\])$/i.test(HOST);
  const tabletUrl = !localOnly && lan[0] ? `http://${lan[0].address}:${PORT}/?code=${code}` : null;
  const label = (t) => `  ${t}:`.padEnd(21) + ' ';
  const lines = [
    '',
    '  Reading Room is open.',
    '',
    `${label('Vault (read-only)')}${VAULT}`,
    `${label(`On this ${computer}`)}http://localhost:${PORT}`,
  ];
  if (tabletUrl) lines.push(`${label(`On your ${tablet}`)}${tabletUrl}`);
  if (localOnly) lines.push(`  Only this ${computer} can reach it (HOST=${HOST}).`, '');
  else {
    if (bonjour) lines.push(`${' '.repeat(18)}or  http://${bonjour}:${PORT}/?code=${code}`);
    lines.push(`${label('Access code')}${code}`, '');
  }
  if (!tabletUrl && !localOnly) lines.push(`  No wifi address found: the ${tablet} can reach Reading Room once the ${computer} is on the network.`, '');
  console.log(lines.join('\n'));
  vault(); // loads the vault and prints any settings problems now, not on the first page
  if (tabletUrl && !process.env.NO_QR) {
    try {
      const qr = (await import('qrcode-terminal')).default;
      console.log(`  Or point the ${tablet} camera at this:\n`);
      qr.generate(tabletUrl, { small: true }, (s) => console.log(s.replace(/^/gm, '  ')));
    } catch {}
  }
  console.log('  Leave this window open while you read. Press Ctrl-C to close Reading Room.\n');
  // Read the notes into the librarian's index in the background, if a model is there.
  models().then(m => {
    if (!m.running) return console.log(`  The librarian is resting: Ollama isn’t running on this ${computer}.\n`);
    if (!m.chat) return console.log('  The librarian needs a model: ollama pull qwen3:30b-a3b-instruct-2507-q4_K_M\n');
    console.log(`  The librarian is in, using ${m.chat}.\n`);
    if (m.embed) refreshIndex(vault()).then(() => console.log(`  Librarian's index ready: ${indexStatus().chunks} sections.\n`)).catch(err => console.error('  Index:', err.message));
  });
});

export { server, DATA };
