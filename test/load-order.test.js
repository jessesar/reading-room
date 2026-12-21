// settings.js, voices.js and library.js import each other; each must load when it is the first one imported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

for (const mod of ['voices.js', 'settings.js', 'library.js']) {
  test(`src/${mod} loads when it is imported first`, () => {
    const url = new URL(`../src/${mod}`, import.meta.url).href;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(url)}); console.log('loaded');`], {
      encoding: 'utf8', env: { ...process.env, READING_ROOM_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'rr-load-')) },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'loaded');
  });
}
