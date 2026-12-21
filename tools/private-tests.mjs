// Runs the owner's private checks, kept outside the repo because they read his notes.
// They live in $RR_PRIVATE/tests (default: reading-room-private/tests, next to this checkout) and
// find this repo through RR_REPO. Without that folder there is nothing to run.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIVATE = process.env.RR_PRIVATE || path.resolve(REPO, '../reading-room-private');
const dir = path.join(PRIVATE, 'tests');
const files = fs.existsSync(dir)
  ? fs.readdirSync(dir).filter(f => /\.test\.m?js$/.test(f)).sort().map(f => path.join(dir, f))
  : [];

if (!files.length) {
  console.log(`No private tests here (looked in ${dir}). Nothing to run.`);
  process.exit(0);
}
const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit', env: { ...process.env, RR_REPO: REPO, RR_PRIVATE: PRIVATE } });
process.exit(r.status ?? 1);
