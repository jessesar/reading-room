// node tools/snapshot/shots.mjs record|check
// Screenshots of the pages whose look lives in browser code, on a scratch server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SHOTS, PRIVATE, startServer } from './setup.mjs';

const mode = process.argv[2];
if (!['record', 'check'].includes(mode)) { console.error('usage: shots.mjs record|check'); process.exit(2); }

// Playwright comes from a scratch install, never package.json.
const candidates = [
  process.env.RR_PLAYWRIGHT,
  path.join(PRIVATE, 'tools-node/node_modules/playwright'),
].filter(Boolean);
const pwPath = candidates.find((p) => fs.existsSync(p));
if (!pwPath) { console.error('No playwright found. Install playwright@1 into ' + path.join(PRIVATE, 'tools-node')); process.exit(2); }
const { chromium } = createRequire(import.meta.url)(pwPath);
// RR_CHROMIUM overrides; else the newest chrome-headless-shell in the Playwright cache.
function findShell() {
  if (process.env.RR_CHROMIUM) return process.env.RR_CHROMIUM;
  const cache = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  const found = [];
  for (const d of fs.existsSync(cache) ? fs.readdirSync(cache) : []) {
    const m = d.match(/^chromium_headless_shell-(\d+)$/);
    if (!m) continue;
    for (const sub of fs.readdirSync(path.join(cache, d))) {
      const exe = path.join(cache, d, sub, 'chrome-headless-shell');
      if (fs.existsSync(exe)) found.push([Number(m[1]), exe]);
    }
  }
  found.sort((a, b) => b[0] - a[0]);
  if (!found.length) { console.error('No chrome-headless-shell found; set RR_CHROMIUM.'); process.exit(2); }
  return found[0][1];
}
const shell = findShell();

const PAGES = [
  { name: 'cloud', route: '/cloud', wait: 6000, full: false },
  { name: 'history', route: '/history', wait: 500, full: true },
  { name: 'home', route: '/', wait: 500, full: true },
];
const THEMES = ['day', 'night'];
const MAX_FRACTION = 0.005, CHANNEL = 24;

const seedRandom = () => {
  let a = 1;
  Math.random = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};

fs.mkdirSync(SHOTS, { recursive: true });
if (mode === 'record') for (const f of fs.readdirSync(SHOTS)) if (f.endsWith('.png')) fs.rmSync(path.join(SHOTS, f));
const srv = await startServer(4791);
const browser = await chromium.launch({ executablePath: shell, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failures = 0;
try {
  for (const theme of THEMES) {
    for (const pg of PAGES) {
      const ctx = await browser.newContext({ viewport: { width: 1290, height: 900 }, reducedMotion: 'reduce', deviceScaleFactor: 1 });
      await ctx.addInitScript(seedRandom);
      await ctx.addInitScript((t) => localStorage.setItem('rr-theme', t), theme);
      const page = await ctx.newPage();
      await page.goto(srv.base + pg.route, { waitUntil: 'load' });
      await page.addStyleTag({ content: '.cloud-intro{display:none!important}*{caret-color:transparent!important}' });
      await page.waitForTimeout(pg.wait);
      // Full pages are taken as stacked 3000px tiles: headless-shell fails on very tall captures.
      const TILE = 3000;
      let tiles = [{ suffix: '', y: 0 }];
      if (pg.full) {
        await page.setViewportSize({ width: 1290, height: TILE });
        await page.waitForTimeout(300);
        const h = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
        tiles = Array.from({ length: Math.ceil(h / TILE) }, (_, i) => ({ suffix: `-${i + 1}`, y: i * TILE }));
      }
      for (const tile of tiles) {
      await page.evaluate((y) => window.scrollTo(0, y), tile.y);
      await page.waitForTimeout(150);
      const png = await page.screenshot();
      const label = `${pg.name}-${theme}${tile.suffix}`;
      const file = path.join(SHOTS, `${label}.png`);
      if (mode === 'record') { fs.writeFileSync(file, png); console.log(`recorded ${path.basename(file)}`); }
      else {
        if (!fs.existsSync(file)) { console.log(`FAIL ${label}: no recorded shot`); failures++; }
        else {
          const cmp = await ctx.newPage();
          const r = await cmp.evaluate(async ([a, b, ch]) => {
            const load = (s) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:image/png;base64,' + s; });
            const [ia, ib] = await Promise.all([load(a), load(b)]);
            if (ia.width !== ib.width || ia.height !== ib.height) return { size: [ia.width, ia.height, ib.width, ib.height] };
            const draw = (i) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height); };
            const da = draw(ia), db = draw(ib), out = new ImageData(ia.width, ia.height);
            let n = 0;
            for (let p = 0; p < da.data.length; p += 4) {
              const d = Math.max(Math.abs(da.data[p] - db.data[p]), Math.abs(da.data[p + 1] - db.data[p + 1]), Math.abs(da.data[p + 2] - db.data[p + 2]));
              if (d > ch) { n++; out.data.set([255, 0, 0, 255], p); } else out.data.set([da.data[p] >> 1, da.data[p + 1] >> 1, da.data[p + 2] >> 1, 255], p);
            }
            const c = document.createElement('canvas'); c.width = ia.width; c.height = ia.height; c.getContext('2d').putImageData(out, 0, 0);
            return { n, total: da.data.length / 4, diff: c.toDataURL('image/png').split(',')[1] };
          }, [fs.readFileSync(file).toString('base64'), png.toString('base64'), CHANNEL]);
          await cmp.close();
          if (r.size) { console.log(`FAIL ${label}: size changed ${r.size.slice(0, 2)} -> ${r.size.slice(2)}`); failures++; fs.writeFileSync(path.join(SHOTS, `${label}.now.png`), png); }
          else {
            const frac = r.n / r.total;
            const ok = frac <= MAX_FRACTION;
            console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${(frac * 100).toFixed(3)}% pixels differ (limit ${MAX_FRACTION * 100}%)`);
            fs.writeFileSync(path.join(SHOTS, `${label}.diff.png`), Buffer.from(r.diff, 'base64'));
            if (!ok) { failures++; fs.writeFileSync(path.join(SHOTS, `${label}.now.png`), png); }
          }
        }
      }
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); srv.stop(); }
if (mode === 'check') console.log(failures ? `\n${failures} shots failed` : '\nAll shots match');
process.exit(failures ? 1 : 0);
