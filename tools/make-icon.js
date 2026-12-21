// Draws public/icon.png: four cloth spines on a shelf, on sage linen.
import fs from 'node:fs';
import zlib from 'node:zlib';

const S = 512;
const px = Buffer.alloc(S * S * 3);
const hex = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rect = (x0, y0, x1, y1, c, shade = 0) => {
  for (let y = Math.max(0, y0); y < Math.min(S, y1); y++)
    for (let x = Math.max(0, x0); x < Math.min(S, x1); x++) {
      const t = (x - x0) / (x1 - x0);
      const k = 1 + shade * (t < 0.25 ? 0.12 * (1 - t / 0.25) : t > 0.7 ? -0.18 * ((t - 0.7) / 0.3) : 0);
      const o = (y * S + x) * 3;
      px[o] = Math.min(255, c[0] * k); px[o + 1] = Math.min(255, c[1] * k); px[o + 2] = Math.min(255, c[2] * k);
    }
};
rect(0, 0, S, S, hex('#E8EBE4'));
const spines = [['#2F4260', 300], ['#6A3F5A', 270], ['#3B4B46', 258], ['#8E7036', 286]];
let x = 104;
for (const [c, h] of spines) {
  rect(x, 392 - h, x + 66, 392, hex(c), 1);
  rect(x + 8, 392 - h + 22, x + 58, 392 - h + 24, hex('#D9DDD3'));
  rect(x + 8, 392 - 50, x + 58, 392 - 48, hex('#D9DDD3'));
  x += 78;
}
rect(80, 392, 432, 408, hex('#3A3F44'));

const raw = Buffer.alloc(S * (S * 3 + 1));
for (let y = 0; y < S; y++) { raw[y * (S * 3 + 1)] = 0; px.copy(raw, y * (S * 3 + 1) + 1, y * S * 3, (y + 1) * S * 3); }
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(new URL('../public/icon.png', import.meta.url), Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
]));
