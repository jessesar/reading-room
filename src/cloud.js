// The cloud: the library as a 3D field of lights, one per page, linked as the
// notes link. The layout is computed here, seeded by title, so the cloud keeps
// its shape between visits and only shifts when the notes do.
import { booksOf, bookId, isBook } from './settings.js';
import { shelvesOf, voiceOf, history, readingPaths, isHeldQuestion, isPartlySettled } from './library.js';

const cache = new WeakMap(); // vault snapshot -> graph

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Each book is a nebula; its anchor is where its pages gather. Four books sit at
// the corners of a tetrahedron; fewer or more are spread as evenly as they can be.
// The camera looks along -z, so two books sit on x and three form a triangle in xy.
const R = 95;
export function anchors(n) {
  if (n <= 0) return [];
  if (n === 1) return [[0, 0, 0]];
  if (n === 2) return [[R * 1.41, 0, 0], [-R * 1.41, 0, 0]]; // as far apart as the tetrahedron's corners
  if (n === 4) return [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]].map(p => p.map(c => c * R));
  const radius = R * Math.sqrt(3);
  if (n === 3) return [0, 1, 2].map(i => [radius * Math.cos(i * 2 * Math.PI / 3), radius * Math.sin(i * 2 * Math.PI / 3), 0]);
  // A Fibonacci sphere: points spaced evenly over the surface.
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / n, ring = Math.sqrt(1 - y * y), th = i * golden;
    return [radius * ring * Math.cos(th), radius * y, radius * ring * Math.sin(th)];
  });
}

export function cloudGraph(v) {
  const hit = cache.get(v);
  if (hit) return hit;

  const BOOKS = booksOf(v).map(bookId);
  const notes = v.library;
  const index = new Map(notes.map((n, i) => [n.title, i]));
  const pairs = new Set();
  const edges = [];
  for (const n of notes) {
    const a = index.get(n.title);
    for (const target of n.links) {
      const to = v.resolve(target);
      if (!to || to.backroom || to === n) continue;
      const b = index.get(to.title);
      if (b === undefined) continue;
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      if (pairs.has(key)) continue;
      pairs.add(key);
      edges.push([a, b]);
    }
  }
  const degree = new Array(notes.length).fill(0);
  for (const [a, b] of edges) { degree[a]++; degree[b]++; }

  const nodes = notes.map((n, i) => {
    const bookIdx = isBook(v, n.title) ? BOOKS.indexOf(n.title) : -1;
    let book = bookIdx;
    if (book < 0) {
      const sh = shelvesOf(v, n.title);
      book = sh.length ? BOOKS.indexOf(sh[0].book.title) : -1;
    }
    return { t: n.title, v: voiceOf(v, n).key, b: book, d: degree[i], s: n.subtitle || '', hub: bookIdx >= 0, q: openness(v, n) };
  });
  // When each page arrived, so the cloud can be watched growing.
  const born = new Map(history(v).map(h => [h.note.title, h.at]));
  // A page not in the history (a book's own note) arrives with the first page,
  // or with its own file when there are no pages at all.
  const first = Math.min(...born.values());
  nodes.forEach((n, i) => {
    const at = born.get(n.t);
    n.a = Number.isFinite(at) ? at : Number.isFinite(first) ? first : Math.min(notes[i].birthtime || Infinity, notes[i].mtime || 0);
  });

  const pos = layout(nodes, edges, anchors(BOOKS.length));
  nodes.forEach((n, i) => { n.p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]].map(x => Math.round(x * 10) / 10); });

  const graph = {
    nodes,
    edges,
    threads: readingPaths(v).map(p => ({ id: p.id, title: p.title, about: p.about || '', pages: (p.notes || []).map(t => index.get(v.resolve(t)?.title)).filter(i => i !== undefined) })).filter(p => p.pages.length > 1),
    books: booksOf(v).map(b => ({ title: bookId(b), name: b.name, cloth: b.colour, nebula: b.light })),
  };
  cache.set(v, graph);
  return graph;
}

// How unsettled a page is: an open question is haze, a settled one a clear light.
function openness(v, n) {
  if (!isHeldQuestion(v, n)) return 0;
  return isPartlySettled(v, n) ? 0.5 : 1;
}

function layout(nodes, edges, places) {
  const N = nodes.length;
  const p = new Float64Array(N * 3);
  const vel = new Float64Array(N * 3);
  const f = new Float64Array(N * 3);
  const anchor = nodes.map(n => (n.b >= 0 ? (places[n.b] || [0, 0, 0]) : [0, 0, 0]));

  nodes.forEach((n, i) => {
    const r = rng(hash(n.t));
    const u = r() * 2 - 1, th = r() * Math.PI * 2, rad = 25 + r() * 45;
    const s = Math.sqrt(1 - u * u);
    p[i * 3] = anchor[i][0] + rad * s * Math.cos(th);
    p[i * 3 + 1] = anchor[i][1] + rad * s * Math.sin(th);
    p[i * 3 + 2] = anchor[i][2] + rad * u;
  });

  const deg = nodes.map(n => Math.max(1, n.d));
  const ITER = 420;
  for (let it = 0; it < ITER; it++) {
    const alpha = 1 - it / ITER;
    f.fill(0);
    // Every page keeps a little space around it.
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        let dx = p[i * 3] - p[j * 3], dy = p[i * 3 + 1] - p[j * 3 + 1], dz = p[i * 3 + 2] - p[j * 3 + 2];
        let d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 1) { dx = (i % 3) - 1 + 0.1; dy = (j % 3) - 1 + 0.1; dz = 0.3; d2 = 1; }
        const d = Math.sqrt(d2);
        const F = 900 / d2;
        const fx = dx / d * F, fy = dy / d * F, fz = dz / d * F;
        f[i * 3] += fx; f[i * 3 + 1] += fy; f[i * 3 + 2] += fz;
        f[j * 3] -= fx; f[j * 3 + 1] -= fy; f[j * 3 + 2] -= fz;
      }
    }
    // Links pull, gently, toward a resting length; hubs don't swallow the rest.
    for (const [a, b] of edges) {
      const dx = p[b * 3] - p[a * 3], dy = p[b * 3 + 1] - p[a * 3 + 1], dz = p[b * 3 + 2] - p[a * 3 + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const k = 0.9 / Math.min(deg[a], deg[b]);
      const F = k * (d - 34);
      const fx = dx / d * F, fy = dy / d * F, fz = dz / d * F;
      f[a * 3] += fx; f[a * 3 + 1] += fy; f[a * 3 + 2] += fz;
      f[b * 3] -= fx; f[b * 3 + 1] -= fy; f[b * 3 + 2] -= fz;
    }
    for (let i = 0; i < N; i++) {
      for (let c = 0; c < 3; c++) {
        const k = i * 3 + c;
        f[k] += (anchor[i][c] - p[k]) * 0.012 - p[k] * 0.002;
        vel[k] = (vel[k] + f[k]) * 0.55;
        const step = Math.max(-12, Math.min(12, vel[k]));
        p[k] += step * (0.15 + 0.85 * alpha);
      }
    }
  }
  // Centre the whole cloud.
  const c = [0, 0, 0];
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) c[k] += p[i * 3 + k] / N;
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] -= c[k];
  return p;
}
