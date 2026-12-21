// npm run release:zip: the committed code (HEAD) as reading-room.zip, one folder named reading-room/,
// without the design notes (docs/superpowers/) and the agents' working notes (.superpowers/).
// Uncommitted changes are not in it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ZIP = path.join(REPO, 'reading-room.zip');
const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' });

const LEFT_OUT = ['docs/superpowers', '.superpowers'];

git('archive', '--format=zip', '--prefix=reading-room/', '-o', ZIP, 'HEAD', '--', '.', ...LEFT_OUT.map(p => `:(exclude)${p}`));
const head = git('rev-parse', '--short', 'HEAD').trim();
const kb = Math.round(fs.statSync(ZIP).size / 1024);
console.log(`\n  ${path.relative(process.cwd(), ZIP) || ZIP}: ${kb} KB, from ${head}.`);
if (git('status', '--porcelain', '--untracked-files=no').trim()) console.log('  You have uncommitted changes; they are not in the zip.');
console.log('');
