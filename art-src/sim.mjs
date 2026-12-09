// Plays Columns WAT offline with a placement bot and writes the frame-by-frame
// pad schedule it used (art-src/out/schedule.json). shoot.mjs replays that
// schedule through romdev and captures the screenshots from the real cart.
//
//   STATE_FRAMES=f1,f2 node art-src/sim.mjs [triplets]
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const here = new URL('.', import.meta.url);
const wasm = await readFile(new URL('../game.wasm', here));
const { instance } = await WebAssembly.instantiate(wasm);
const e = instance.exports;
e.wc_get_info();
e.wc_init();
const board = new Uint8Array(e.memory.buffer, 3740000, 78);
const pad = new Uint32Array(e.memory.buffer, 224, 1);
const W = 6, H = 13;

const BTN = { a: 1, down: 512, left: 1024, right: 2048 };
const schedule = [], marks = [], states = {};
const want = new Set((process.env.STATE_FRAMES || '').split(',').filter(Boolean).map(Number));
let cx = 2; // the triplet's column (the game does not export it; moves are tracked here)
function frame(mask) {
  pad[0] = mask; e.wc_render(); schedule.push(mask);
  if (want.has(schedule.length)) states[schedule.length] = {
    board: [...board], cx, cy: e.debug_y.value,
    gems: [e.debug_gem_bottom.value, e.debug_gem_middle.value, e.debug_gem_top.value],
  };
}
function tap(mask) { frame(mask); frame(0); }

// The game's own rules ($mark, $collapse, $resolve), on a copy.
function resolve(b) {
  let cleared = 0, chain = 0, score = 0;
  for (;;) {
    const hit = new Uint8Array(78);
    let found = false;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = b[y * W + x];
      if (!v) continue;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
        const ok = (k) => { const xx = x + dx * k, yy = y + dy * k; return xx >= 0 && xx < W && yy < H && b[yy * W + xx] === v; };
        if (ok(1) && ok(2)) { found = true; for (let k = 0; k < 3; k++) hit[(y + dy * k) * W + x + dx * k] = 1; }
      }
    }
    if (!found) break;
    chain++;
    let n = 0;
    for (let x = 0; x < W; x++) {
      const col = [];
      for (let y = H - 1; y >= 0; y--) { const v = b[y * W + x]; if (v && !hit[y * W + x]) col.push(v); else if (hit[y * W + x]) n++; }
      for (let y = H - 1, i = 0; y >= 0; y--, i++) b[y * W + x] = col[i] || 0;
    }
    cleared += n; score += n * 10 * chain;
  }
  return { cleared, chain, score };
}
function landing(b, x) { let y = -1; while (y + 1 < H && !b[(y + 1) * W + x]) y++; return y; }

function evaluate(gems, x) {
  const b = Uint8Array.from(board);
  const y = landing(b, x);
  if (y < 2) return null;
  b[y * W + x] = gems[0]; b[(y - 1) * W + x] = gems[1]; b[(y - 2) * W + x] = gems[2];
  const r = resolve(b);
  const heights = [];
  for (let c = 0; c < W; c++) heights.push(H - 1 - landing(b, c));
  const maxH = Math.max(...heights);
  // Pairs of like neighbours set up later matches (and chains).
  let pairs = 0;
  for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
    const v = b[yy * W + xx]; if (!v) continue;
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
      const nx = xx + dx, ny = yy + dy;
      if (nx >= 0 && nx < W && ny < H && b[ny * W + nx] === v) pairs++;
    }
  }
  const danger = TALL ? Math.max(0, maxH - 10) : Math.max(0, maxH - 6);
  // tall: fill the well without clearing, keeping like jewels next to each
  // other, until it is two-thirds full; then take the matches and chains.
  if (TALL && hoarding) return { v: -r.cleared * 500 + pairs * 6 - danger * danger * 60 - Math.max(...heights.map((h) => h)) * 0, r };
  return { v: r.score * 3 + r.chain * 40 + pairs * 4 - danger * danger * 60 - heights.reduce((a, c) => a + c, 0) * (TALL ? 0 : 2), r };
}

const count = Number(process.argv[2] || 80);
const TALL = process.argv[3] === 'tall';
let hoarding = TALL;
for (let turn = 0; turn < count && !e.debug_game_over.value; turn++) {
  { let top = 0; for (let c = 0; c < W; c++) top = Math.max(top, H - 1 - landing(board, c)); if (top >= 9) hoarding = false; else if (top <= 3) hoarding = TALL; }
  let gems = [e.debug_gem_bottom.value, e.debug_gem_middle.value, e.debug_gem_top.value];
  let best = null;
  for (let cyc = 0; cyc < 3; cyc++) {
    // A: bottom <- top, middle <- bottom, top <- middle (the game's forward cycle).
    const g = [gems[0], gems[1], gems[2]];
    for (let i = 0; i < cyc; i++) { const t = g[2]; g[2] = g[1]; g[1] = g[0]; g[0] = t; }
    for (let x = 0; x < W; x++) {
      const r = evaluate(g, x);
      if (r && (!best || r.v > best.v)) best = { ...r, cyc, x };
    }
  }
  if (!best) best = { cyc: 0, x: cx };
  for (let i = 0; i < best.cyc; i++) tap(BTN.a);
  while (cx > best.x && !board[e.debug_y.value * W + cx - 1]) { tap(BTN.left); cx--; }
  while (cx < best.x && !board[e.debug_y.value * W + cx + 1]) { tap(BTN.right); cx++; }
  let n = 0;
  const before = e.debug_y.value;
  // Hold Down until the triplet locks and the next one appears at the top.
  let last = e.debug_y.value;
  while (n++ < 600 && !e.debug_game_over.value) {
    frame(BTN.down);
    const y = e.debug_y.value;
    if (y < last) break;
    last = y;
  }
  cx = 2;
  for (let i = 0; i < 4; i++) frame(0);
  marks.push({ frame: schedule.length, turn, chain: best.r?.chain || 0, cleared: best.r?.cleared || 0, before });
}
await mkdir(new URL('out/', here), { recursive: true });
await writeFile(new URL('out/schedule.json', here), JSON.stringify({ schedule, marks, board: [...board], states }));
console.log(`frames ${schedule.length}, over ${e.debug_game_over.value}`);
console.log(marks.filter((m) => m.chain).map((m) => `${m.frame}:${m.cleared}x${m.chain}`).join(' '));
