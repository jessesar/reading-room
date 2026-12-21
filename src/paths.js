// Where things live: the app's data folder, and which vault to read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.READING_ROOM_DATA || path.join(ROOT, 'data');

export function expandHome(p, home = os.homedir()) {
  if (p === '~') return home;
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(home, p.slice(2));
  return p;
}

// The vault is READING_ROOM_VAULT, else "vault" in <data>/config.json.
// Returns { path } when one is named, or { path: null } when neither is.
// A named folder that isn't there gives { path, missing: true }.
export function resolveVault({ env = process.env, dataDir = DATA, home = os.homedir() } = {}) {
  let named = (env.READING_ROOM_VAULT || '').trim();
  if (!named) {
    try {
      const cfg = JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
      if (typeof cfg?.vault === 'string') named = cfg.vault.trim();
    } catch {}
  }
  if (!named) return { path: null };
  const full = path.resolve(expandHome(named, home));
  let ok = false;
  try { ok = fs.statSync(full).isDirectory(); } catch {}
  return ok ? { path: full } : { path: full, missing: true };
}

// The calm message for start-up when there is no usable vault.
export function noVaultMessage(found, dataDir = DATA) {
  const configFile = path.join(dataDir, 'config.json');
  const how = [
    '  Tell me where your vault is in either of two ways:',
    '',
    '    1. Set it for one run:   READING_ROOM_VAULT=~/path/to/your/vault npm start',
    `    2. Or save it once, in ${configFile}:`,
    '         { "vault": "~/path/to/your/vault" }',
    '',
  ];
  if (found?.missing) return ['', `  I can't find a folder at ${found.path}.`, '', ...how].join('\n');
  return ['', '  Reading Room doesn’t know which vault to open yet.', '', ...how].join('\n');
}
