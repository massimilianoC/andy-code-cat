/**
 * Renders the home's Andy sprite into docs/brand/andy.gif, the animation shown in the README.
 *
 * The frames are drawn by AndySprite's own draw() (apps/web/components/brand/AndySprite.tsx),
 * extracted from the source and run against a minimal canvas stand-in, so the GIF matches the home
 * pixel for pixel: two idle cycles at 140 ms, then two typewriter pages at 110 ms, 3x scale
 * (144x120), transparent background. No dependency beyond esbuild, already in the workspace.
 *
 * Usage, from the repository root:
 *   node scripts/make-andy-gif.mjs apps/web/components/brand/AndySprite.tsx docs/brand/andy.gif
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { transformSync } = createRequire(process.cwd() + "/")("esbuild");

const [, , spritePath, outPath] = process.argv;
const src = readFileSync(spritePath, "utf8");
const body = src.slice(src.indexOf("const PALETTE"), src.indexOf("export function AndySprite"));
const js = transformSync(body, { loader: "ts" }).code;
const { draw, PALETTE, W, H, IDLE } = new Function(`${js}; return { draw, PALETTE, W, H, IDLE };`)();

const SCALE = 3, WIDTH = W * SCALE, HEIGHT = H * SCALE;
const colors = [...new Set(Object.values(PALETTE).map((c) => c.toLowerCase()))];
const table = ["#000000", ...colors]; // index 0 = transparent
const indexOf = new Map(table.map((c, i) => [c, i]));
const N = Math.max(1, Math.ceil(Math.log2(table.length)) - 1); // table size 2^(N+1)
while (table.length < 2 ** (N + 1)) table.push("#000000");

function render(state, t) {
  const pixels = new Uint8Array(WIDTH * HEIGHT);
  let fill = 0;
  const ctx = {
    set fillStyle(c) { fill = indexOf.get(String(c).toLowerCase()) ?? 0; },
    fillRect(x, y, w, h) {
      const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
      const x1 = Math.min(WIDTH, Math.round(x + w)), y1 = Math.min(HEIGHT, Math.round(y + h));
      for (let yy = y0; yy < y1; yy++) pixels.fill(fill, yy * WIDTH + x0, yy * WIDTH + x1);
    },
    clearRect(x, y, w, h) { const f = fill; fill = 0; this.fillRect(x, y, w, h); fill = f; },
  };
  draw(ctx, SCALE, state, t);
  return pixels;
}

function lzw(indices, minCodeSize) {
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let codeSize = minCodeSize + 1, next = eoi + 1, dict = new Map();
  const out = []; let cur = 0, bits = 0;
  const emit = (code) => { cur |= code << bits; bits += codeSize; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = prefix * 256 + k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next === 4096) { emit(clear); next = eoi + 1; codeSize = minCodeSize + 1; dict = new Map(); }
    else { if (next >= (1 << codeSize)) codeSize++; dict.set(key, next++); }
    prefix = k;
  }
  emit(prefix); emit(eoi);
  if (bits > 0) out.push(cur & 255);
  return out;
}

const bytes = [];
const u16 = (v) => bytes.push(v & 255, (v >> 8) & 255);
const str = (s) => [...s].forEach((ch) => bytes.push(ch.charCodeAt(0)));
str("GIF89a"); u16(WIDTH); u16(HEIGHT); bytes.push(0x80 | (7 << 4) | N, 0, 0);
for (const c of table) bytes.push(parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16));
bytes.push(0x21, 0xff, 0x0b); str("NETSCAPE2.0"); bytes.push(0x03, 0x01, 0, 0, 0);

const frames = [];
for (let t = 0; t < IDLE.length * 2; t++) frames.push({ state: "idle", t, delay: 14 });   // 140 ms, as on the home
for (let t = 0; t < 60; t++) frames.push({ state: "typing", t, delay: 11 });              // two typewriter pages, 110 ms
const minCodeSize = N + 1;
for (const f of frames) {
  bytes.push(0x21, 0xf9, 0x04, 0x09); u16(f.delay); bytes.push(0, 0); // dispose to background, transparent index 0
  bytes.push(0x2c); u16(0); u16(0); u16(WIDTH); u16(HEIGHT); bytes.push(0);
  bytes.push(minCodeSize);
  const data = lzw(render(f.state, f.t), minCodeSize);
  for (let i = 0; i < data.length; i += 255) { const chunk = data.slice(i, i + 255); bytes.push(chunk.length, ...chunk); }
  bytes.push(0);
}
bytes.push(0x3b);
writeFileSync(outPath, Buffer.from(bytes));
console.log(`${outPath}: ${WIDTH}x${HEIGHT}, ${frames.length} frames, ${table.length} colours, ${bytes.length} bytes`);
