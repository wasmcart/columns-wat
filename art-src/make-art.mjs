// Draws the launcher art for Columns WAT (icon, cover, background, logo) with
// the game's own drawing rules: its 13x13 jewel with the white glint and the
// dark notch, its brown frame and dark well, its 3x5 font and colours read
// straight out of game.wat, and real board states from the bot's game
// (art-src/out/schedule.json, from sim.mjs with STATE_FRAMES=3440,4600).
// Everything is drawn at a whole-number scale of the game's 320x240 grid.
//
//   STATE_FRAMES=3440,4600 node art-src/sim.mjs 200 tall
//   node art-src/make-art.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const wat = readFileSync(new URL('game.wat', root), 'utf8');
const { states } = JSON.parse(readFileSync(new URL('art-src/out/schedule.json', root), 'utf8'));
const artDir = new URL('art/', root);
mkdirSync(artDir, { recursive: true });

// The font: $glyph's (char -> 15-bit 3x5 bitmap) table.
const GLYPH = {};
for (const m of wat.matchAll(/\(i32\.eq \(local\.get \$c\) \(i32\.const (\d+)\)\) \(then \(return \(i32\.const (\d+)\)\)\)/g)) {
  GLYPH[String.fromCharCode(Number(m[1]))] = Number(m[2]);
}
// The jewel colours: $color's table (value 7 is its fall-through).
const COLOR = [null];
for (const m of wat.matchAll(/\(local\.get \$v\) \(i32\.const \d\)\) \(then \(return \(i32\.const 0x00([0-9a-f]{6})\)\)\)/g)) COLOR.push(m[1]);
const BG = '100820', FRAME = '704028', WELL = '100818', EMPTY = '181428', NOTCH = '302050', TITLE = 'f8c850';
if (COLOR.length !== 7 || !GLYPH.C) throw new Error('could not read the colour or font tables from game.wat');

function hex(c) { return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)]; }

class Canvas {
  constructor(w, h) { this.w = w; this.h = h; this.px = new Uint8ClampedArray(w * h * 4); }
  fill(x, y, w, h, c, a = 255) {
    const [r, g, b] = typeof c === 'string' ? hex(c) : c;
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    const k = a / 255;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const i = (yy * this.w + xx) * 4, old = this.px[i + 3] / 255;
      const outA = k + old * (1 - k);
      if (outA === 0) continue;
      this.px[i] = (r * k + this.px[i] * old * (1 - k)) / outA;
      this.px[i + 1] = (g * k + this.px[i + 1] * old * (1 - k)) / outA;
      this.px[i + 2] = (b * k + this.px[i + 2] * old * (1 - k)) / outA;
      this.px[i + 3] = outA * 255;
    }
  }
  gradient(top, bottom) {
    const a = hex(top), b = hex(bottom);
    for (let y = 0; y < this.h; y++) this.fill(0, y, this.w, 1, a.map((v, i) => v + (b[i] - v) * (y / (this.h - 1))));
  }
  save(name) {
    const raw = new URL(`art-src/out/${name}.rgba`, root);
    writeFileSync(raw, this.px);
    execFileSync('magick', ['-size', `${this.w}x${this.h}`, '-depth', '8', `rgba:${raw.pathname}`,
      '-define', 'png:compression-level=9', new URL(name, artDir).pathname]);
  }
}

// $gem: a 13x13 jewel, a white 5x3 glint at (2,2), a dark 2x3 notch at (9,8).
function gem(cv, x, y, v, s, a = 255) {
  cv.fill(x, y, 13 * s, 13 * s, COLOR[v], a);
  cv.fill(x + 2 * s, y + 2 * s, 5 * s, 3 * s, 'ffffff', a);
  cv.fill(x + 9 * s, y + 8 * s, 2 * s, 3 * s, NOTCH, a);
}
// $text: 3x5 glyphs on a 4-pixel advance.
function text(cv, str, x, y, s, c) {
  [...str].forEach((ch, i) => {
    const b = GLYPH[ch] || 0;
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++)
      if ((b >>> (gy * 3 + gx)) & 1) cv.fill(x + (i * 4 + gx) * s, y + gy * s, s, s, c);
  });
}
const textWidth = (str, s) => (str.length * 4 - 1) * s;
// The name with a thin dark outline and a drop shadow, to read over anything.
function title(cv, str, x, y, s) {
  const o = Math.max(2, Math.round(s / 8)), d = Math.round(s / 4) + o;
  for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o], [-o, -o], [o, o], [-o, o], [o, -o]]) text(cv, str, x + dx, y + dy, s, BG);
  text(cv, str, x + d, y + d, s, BG);
  text(cv, str, x, y, s, TITLE);
}

// $c_draw's frame, well and board (row pitch 15, column pitch 14), with the
// falling triplet; (x, y) is the frame's top-left corner, as at (62, 12).
function well(cv, st, x, y, s) {
  cv.fill(x, y, 104 * s, 218 * s, FRAME);
  cv.fill(x + 6 * s, y + 6 * s, 92 * s, 206 * s, WELL);
  const cell = (c, r) => [x + (10 + c * 14) * s, y + (10 + r * 15) * s];
  for (let r = 0; r < 13; r++) for (let c = 0; c < 6; c++) {
    const v = st.board[r * 6 + c] & 7, [cx, cy] = cell(c, r);
    if (v) gem(cv, cx, cy, v, s); else cv.fill(cx, cy, 13 * s, 13 * s, EMPTY);
  }
  st.gems.forEach((v, i) => { if (st.cy - i >= 0) gem(cv, ...cell(st.cx, st.cy - i), v, s); });
}

const full = states[3440], late = states[4600];
if (!full || !late) throw new Error('run sim.mjs with STATE_FRAMES=3440,4600 first');

// ---- logo: the name in the game's font and title colour, transparent
{
  // The name as the game draws it: COLUMNS. (Its W reads as an H at this
  // size, so the repo's WAT suffix stays in the manifest title only.)
  const s = 44, w = textWidth('COLUMNS', s);
  const cv = new Canvas(1280, 5 * s + 48);
  title(cv, 'COLUMNS', Math.round((1280 - w) / 2) - 6, 18, s);
  cv.save('logo.png');
}

// ---- cover: 1200 x 1800; the name over the packed well, triplets falling
// down both sides as the game's columns do
{
  const cv = new Canvas(1200, 1800);
  cv.gradient('1c1036', BG);
  const s = 7;
  const fx = Math.round((1200 - 104 * s) / 2);
  // Faint triplets in the margins, in the game's jewels.
  const side = [[78, 430, [5, 2, 1]], [92, 1120, [3, 4, 6]], [1044, 640, [1, 6, 3]], [1030, 1330, [2, 5, 4]]];
  for (const [x, y, gs] of side) gs.forEach((v, i) => gem(cv, x, y + i * 15 * 6, v, 6));
  well(cv, full, fx, 300, s);
  const ts = 38;
  title(cv, 'COLUMNS', Math.round((1200 - textWidth('COLUMNS', ts)) / 2), 52, ts);
  cv.save('cover.png');
}

// ---- background: 1920 x 1080, no text; the well at right, calm at left
{
  const cv = new Canvas(1920, 1080);
  cv.gradient('1c1036', BG);
  const s = 5;
  well(cv, late, 1230, 1080 - 218 * s + 5, s);
  // A few triplets falling down the left, faint, clear of the logo's middle band.
  for (const [x, y, gs] of [[180, 60, [6, 1, 3]], [560, 780, [2, 4, 5]], [960, 120, [3, 5, 1]], [90, 820, [4, 3, 2]]])
    gs.forEach((v, i) => gem(cv, x, y + i * 15 * 4, v, 4));
  cv.save('background.png');
}

// ---- icon: 512 x 512, no text; one falling triplet of three jewels, inside
// the centre 80% circle
{
  const cv = new Canvas(512, 512);
  cv.fill(0, 0, 512, 512, BG);
  const s = 9, h = (2 * 15 + 13) * s;
  const x = Math.round((512 - 13 * s) / 2), y = Math.round((512 - h) / 2);
  [3, 2, 5].forEach((v, i) => gem(cv, x, y + i * 15 * s, v, s));
  cv.save('icon.png');
}
console.log('wrote art/logo.png cover.png background.png icon.png');
