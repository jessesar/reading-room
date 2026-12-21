// The cloud gathers each book's pages into its own nebula, however many books there are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.READING_ROOM_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-cloud-'));

const { anchors, cloudGraph } = await import('../src/cloud.js');
const { parseNote, build } = await import('../src/vault.js');
const { bindSettings } = await import('../src/settings.js');

test('anchors: finite and distinct for one to eight books', () => {
  for (let n = 1; n <= 8; n++) {
    const a = anchors(n);
    assert.equal(a.length, n);
    assert.ok(a.every(p => p.length === 3 && p.every(Number.isFinite)), `${n} books: finite`);
    assert.equal(new Set(a.map(p => p.join())).size, n, `${n} books: distinct`);
  }
});

test('anchors: four are exactly the tetrahedron, one the origin, two on the x axis, as far apart as the corners of four', () => {
  assert.deepEqual(anchors(4), [[95, 95, 95], [-95, -95, 95], [-95, 95, -95], [95, -95, -95]]);
  assert.deepEqual(anchors(1), [[0, 0, 0]]);
  const [a, b] = anchors(2);
  assert.ok(a[0] > 0 && a[1] === 0 && a[2] === 0 && b[0] === -a[0]);
  assert.ok(Math.abs(2 * a[0] - 95 * 2 * Math.sqrt(2)) < 1, 'about the spacing of the tetrahedron corners');
});

test('anchors: three form a triangle in the xy-plane, facing the camera; five or more sit on one sphere', () => {
  const R = 95 * Math.sqrt(3);
  const t = anchors(3);
  assert.ok(t.every(p => p[2] === 0 && Math.abs(Math.hypot(p[0], p[1]) - R) < 1e-9));
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  assert.ok(Math.abs(d(t[0], t[1]) - d(t[1], t[2])) < 1e-9 && Math.abs(d(t[1], t[2]) - d(t[2], t[0])) < 1e-9);
  for (let n = 5; n <= 8; n++) assert.ok(anchors(n).every(p => Math.abs(Math.hypot(...p) - R) < 1e-9), `${n} books on the sphere`);
});

test('a vault of three books has three nebula centres, apart from each other', () => {
  const notes = [];
  for (const f of ['Alpha', 'Beta', 'Gamma']) for (let i = 1; i <= 4; i++) notes.push(Object.assign(parseNote(`${f}/${f} ${i}.md`, `Page ${i}.`, { folders: [], files: [] }), { mtime: 1e12 + i, birthtime: 1e12 + i }));
  const g = cloudGraph(bindSettings(build(notes), { books: null }, []));
  assert.equal(g.books.length, 3);
  const centres = g.books.map((_, b) => {
    const ps = g.nodes.filter(n => n.b === b).map(n => n.p);
    assert.equal(ps.length, 4);
    return [0, 1, 2].map(k => ps.reduce((s, p) => s + p[k], 0) / ps.length);
  });
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    assert.ok(Math.hypot(...centres[i].map((c, k) => c - centres[j][k])) > 100, `books ${i} and ${j} are apart`);
    assert.ok(Math.hypot(centres[i][0] - centres[j][0], centres[i][1] - centres[j][1]) > 70, `books ${i} and ${j} are apart as the camera sees them (xy)`);
  }
});

test('two books are apart in the camera view, by more than a cluster is wide', () => {
  const [a, b] = anchors(2);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 140);
});
