// Generates the PWA PNG icons from the brand mark geometry (no dependencies).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const segD = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
// glyph in a 40x40 box (same as the SVG mark)
function glyph(x, y) {
  const r = 1.6;
  // "P": stem + bowl (matches the SVG mark)
  let d = Math.min(segD(x, y, 13, 29, 13, 11), segD(x, y, 13, 11, 21, 11), segD(x, y, 21, 22, 13, 22));
  if (x >= 21) d = Math.min(d, Math.abs(Math.hypot(x - 21, y - 16.5) - 5.5));
  if (d <= r) return true;
  return Math.hypot(x - 30.5, y - 10) <= 2.4;
}
function draw(size, { maskable = false, rounded = true } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const S = 4; // supersampling
  const scale = maskable ? 0.72 : 1; // keep glyph inside the maskable safe zone
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let a = 0, rr = 0, gg = 0, bb = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const u = ((px + (sx + 0.5) / S) / size) * 40, v = ((py + (sy + 0.5) / S) / size) * 40;
      // background: rounded square (or full bleed for maskable)
      const rad = 11, inside = maskable || !rounded || (() => { const qx = Math.max(Math.abs(u - 20) - (20 - rad), 0), qy = Math.max(Math.abs(v - 20) - (20 - rad), 0); return Math.hypot(qx, qy) <= rad; })();
      if (!inside) continue;
      const t = (u + v) / 80; // gradient f5b456 -> e0742f
      let c = [245 + (224 - 245) * t, 180 + (116 - 180) * t, 86 + (47 - 86) * t];
      const gu = (u - 20) / scale + 20, gv = (v - 20) / scale + 20;
      if (glyph(gu, gv)) c = [26, 20, 56];
      a++; rr += c[0]; gg += c[1]; bb += c[2];
    }
    const i = (py * size + px) * 4;
    if (a) { buf[i] = rr / a; buf[i + 1] = gg / a; buf[i + 2] = bb / a; buf[i + 3] = (a / (S * S)) * 255; }
  }
  return png(size, size, buf);
}

fs.writeFileSync(path.join(OUT, 'icon-192.png'), draw(192));
fs.writeFileSync(path.join(OUT, 'icon-512.png'), draw(512));
fs.writeFileSync(path.join(OUT, 'icon-maskable-512.png'), draw(512, { maskable: true }));
fs.writeFileSync(path.join(OUT, 'apple-touch-icon.png'), draw(180, { rounded: false }));
fs.writeFileSync(path.join(OUT, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f5b456"/><stop offset="1" stop-color="#e0742f"/></linearGradient></defs><rect width="40" height="40" rx="11" fill="url(#g)"/><path d="M13 29V11h8a5.5 5.5 0 0 1 0 11h-8" fill="none" stroke="#1a1438" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="30.5" cy="10" r="2.4" fill="#1a1438"/></svg>`);
console.log('Icons written to', OUT);
