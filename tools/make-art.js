// Draws the tray icon, the app icon and a preview of the room to PNG files,
// using the same drawing code as the app. No dependencies.
//   node tools/make-art.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const art = require('../src/renderer/pixelart');

function canvas(w, h) {
  const px = Buffer.alloc(w * h * 4); // transparent
  return {
    w, h, px, fillStyle: '#000000',
    fillRect(x, y, rw, rh) {
      const c = this.fillStyle.replace('#', '');
      const rgb = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
      for (let j = Math.max(0, y); j < Math.min(h, y + rh); j++)
        for (let i = Math.max(0, x); i < Math.min(w, x + rw); i++) {
          const o = (j * w + i) * 4;
          px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; px[o + 3] = 255;
        }
    },
  };
}

function scale(cv, k) {
  const out = canvas(cv.w * k, cv.h * k);
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++)
    cv.px.copy(out.px, (y * out.w + x) * 4, ((y / k | 0) * cv.w + (x / k | 0)) * 4, ((y / k | 0) * cv.w + (x / k | 0)) * 4 + 4);
  return out;
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(cv, file) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(cv.w, 0); ihdr.writeUInt32BE(cv.h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((cv.w * 4 + 1) * cv.h);
  for (let y = 0; y < cv.h; y++) cv.px.copy(raw, y * (cv.w * 4 + 1) + 1, y * cv.w * 4, (y + 1) * cv.w * 4);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

const root = path.join(__dirname, '..');
// Tray icon: the face (rows 0-15, cols 4-19 of the idle frame).
const face = canvas(art.W, art.H);
art.drawSprite(face, art.SPRITES.idle[0], 0, 0);
const icon = canvas(16, 16);
for (let y = 0; y < 16; y++) face.px.copy(icon.px, y * 16 * 4, (y * art.W + 4) * 4, (y * art.W + 20) * 4);
png(icon, path.join(root, 'assets/tray.png'));
png(scale(icon, 16), path.join(root, 'assets/icon.png'));

// Every sprite frame, plus one glitched frame.
let seed = 7; const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const strip = [...Object.values(art.SPRITES).flat(), art.glitchFrame(art.SPRITES.idle[0], rng)];
const sheet = canvas(strip.length * (art.W + 2), art.H + 2);
sheet.fillStyle = '#14161f'; sheet.fillRect(0, 0, sheet.w, sheet.h);
strip.forEach((f, i) => art.drawSprite(sheet, f, i * (art.W + 2) + 1, 1));
png(scale(sheet, 4), path.join(root, 'docs/sprites.png'));

// The same frames as a grid, 12 to a row.
const COLS = 12, ROWS = Math.ceil(strip.length / COLS);
const faces = canvas(COLS * (art.W + 2), ROWS * (art.H + 2));
faces.fillStyle = '#14161f'; faces.fillRect(0, 0, faces.w, faces.h);
strip.forEach((f, i) => art.drawSprite(faces, f, (i % COLS) * (art.W + 2) + 1, Math.floor(i / COLS) * (art.H + 2) + 1));
png(scale(faces, 4), path.join(root, 'docs/expressions.png'));

// Every scene at every time of day, with the companion in it (top 84 rows, above the text box).
const VIS = 84;
const grid = canvas(art.PHASES.length * (art.SCENE_W + 2), art.SCENES.length * (VIS + 2));
grid.fillStyle = '#000000'; grid.fillRect(0, 0, grid.w, grid.h);
art.SCENES.forEach((scene, r) => art.PHASES.forEach((phase, c) => {
  const s = canvas(art.SCENE_W, art.SCENE_H);
  art.drawScene(s, scene, phase, 0);
  art.drawSprite(s, art.SPRITES.idle[0], art.CHAR_X, art.CHAR_Y);
  for (let y = 0; y < VIS; y++) s.px.copy(grid.px, ((r * (VIS + 2) + 1 + y) * grid.w + c * (art.SCENE_W + 2) + 1) * 4, y * s.w * 4, (y + 1) * s.w * 4);
}));
png(scale(grid, 3), path.join(root, 'docs/scenes.png'));

// Preview: bedroom at night.
const prev = canvas(art.SCENE_W, VIS);
art.drawScene(prev, 'bedroom', 'night', 0);
art.drawSprite(prev, art.SPRITES.idle[0], art.CHAR_X, art.CHAR_Y);
png(scale(prev, 4), path.join(root, 'docs/preview.png'));
console.log('wrote icons, docs/sprites.png, docs/expressions.png, docs/scenes.png, docs/preview.png;', strip.length, 'frames');
