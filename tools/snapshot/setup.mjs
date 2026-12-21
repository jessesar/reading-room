// Shared by run.mjs and shots.mjs: the frozen vault, a scratch data dir, a scratch server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Your private folder: a frozen copy of your vault, its settings and the baseline.
// Set RR_PRIVATE, or keep it next to this checkout as reading-room-private.
export const PRIVATE = process.env.RR_PRIVATE || path.resolve(REPO, '../reading-room-private');
export const VAULT = path.join(PRIVATE, 'vault');
export const BASELINE = path.join(PRIVATE, 'baseline');
export const SHOTS = path.join(PRIVATE, 'shots');

// Guard: the harness writes into VAULT (settings file). Never let that be the live vault.
{
  const real = (x) => { try { return fs.realpathSync(x); } catch { return path.resolve(x); } };
  const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);
  // Your live vault, if known (RR_LIVE_VAULT, else the one this checkout remembers): never touched.
  let live = process.env.RR_LIVE_VAULT;
  if (!live) { try { live = JSON.parse(fs.readFileSync(path.join(REPO, 'data/config.json'), 'utf8')).vault; } catch {} }
  const isLive = live && (inside(real(VAULT), real(live)) || inside(real(live), real(VAULT)));
  if (isLive || !inside(real(VAULT), real(PRIVATE))) {
    console.error(`Refusing to run: the frozen vault (${VAULT}) must be inside the private dir (${PRIVATE}) and must not be your live vault${live ? ` (${live})` : ''}.`);
    process.exit(1);
  }
}
const FREEZE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'freeze-time.mjs');

// The owner's settings file lives outside the vault copy; put it where the app looks for it.
export function placeSettings() {
  const canonical = path.join(PRIVATE, 'reading-room.yaml');
  const target = path.join(VAULT, 'reading-room.yaml');
  if (fs.existsSync(canonical)) fs.copyFileSync(canonical, target);
  else fs.rmSync(target, { force: true });
}

export function env(dataDir) {
  return {
    ...process.env,
    READING_ROOM_VAULT: VAULT,
    READING_ROOM_DATA: dataDir,
    NO_QR: '1',
    OLLAMA_HOST: 'http://127.0.0.1:9',
    TZ: 'Europe/Amsterdam',
    HOST: '127.0.0.1',
  };
}

// Starts the app on a scratch data dir; resolves when it is listening.
export async function startServer(port) {
  placeSettings();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-snap-'));
  fs.cpSync(path.join(PRIVATE, 'data-seed'), dataDir, { recursive: true });
  const child = spawn(process.execPath, ['--import', FREEZE, path.join(REPO, 'src/server.js')], {
    env: { ...env(dataDir), PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], cwd: REPO,
  });
  let out = '';
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start:\n' + out)), 30000);
    child.stdout.on('data', (b) => { out += b; if (/Reading Room is open/.test(out)) { clearTimeout(t); resolve(); } });
    child.stderr.on('data', (b) => { out += b; });
    child.on('exit', (c) => reject(new Error(`server exited ${c}:\n${out}`)));
  });
  const stop = () => { child.removeAllListeners('exit'); child.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); };
  return { base: `http://127.0.0.1:${port}`, stop, dataDir };
}

// The system prompt: systemPrompt(v) if the app has it, else SYSTEM.
export function systemPromptText() {
  return runNode(`
    const ask = await import(${JSON.stringify(path.join(REPO, 'src/ask.js'))});
    const { vault } = await import(${JSON.stringify(path.join(REPO, 'src/vault.js'))});
    process.stdout.write(typeof ask.systemPrompt === 'function' ? String(ask.systemPrompt(vault())) : ask.SYSTEM);`);
}

// rel -> {key, text} from voiceOf, for every note (library and back room).
export function voicesJson() {
  return runNode(`
    const { vault } = await import(${JSON.stringify(path.join(REPO, 'src/vault.js'))});
    const { voiceOf } = await import(${JSON.stringify(path.join(REPO, 'src/library.js'))});
    const v = vault(); const out = {};
    for (const n of v.notes) { const x = voiceOf(v, n); out[n.rel] = { key: x.key, text: x.text }; }
    process.stdout.write(JSON.stringify(out, null, 1));`);
}

function runNode(code) {
  placeSettings();
  return new Promise((resolve, reject) => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-snap-'));
    const c = spawn(process.execPath, ['--import', FREEZE, '--input-type=module', '-e', code], { env: env(dataDir), cwd: REPO });
    let out = '', err = '';
    c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { err += b; });
    c.on('close', (status) => { fs.rmSync(dataDir, { recursive: true, force: true }); status ? reject(new Error(err)) : resolve(out); });
  });
}
