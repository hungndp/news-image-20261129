// news-image-20261129 — "The World in One Day": Sunday 29 November 2026.
// A program that draws the day's world news in one 1024x1024 image.
// Node 22 standard library only (node:zlib, node:crypto, node:fs, node:path).
// Own PNG encoder, own 5x7 pixel font, hand-drawn vector scenes. No network,
// no system fonts, no files read at run time, no dependencies. Deterministic:
// two runs write byte-identical /output/entry.png (MAKEFUN_OUTPUT_DIR outside
// the grader). 40 stories, 10 regions, 17 fields, UTC timeline, date check.
//
// Sources (29 Nov 2026 editions): Reuters world news summary, AP via WSOC,
// BBC/Reuters roundups, The Guardian, NASA, Spaceflight Now, ESPN, Adobe
// Analytics, Al Jazeera via DailyFoxNews, Radio Generation Kenya, Paris Times,
// World in Summary. See README.md for the full source list.

import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Deterministic PRNG (mulberry32) — all texture/grain comes from this.
// ---------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// CRC32 (PNG chunks) — table-driven, standard polynomial 0xEDB88320.
// ---------------------------------------------------------------------------
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w: number, h: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Canvas: an RGB framebuffer with small vector drawing primitives.
// ---------------------------------------------------------------------------
type RGB = [number, number, number];
const W = 1024;
const H = 1024;
const fb = new Uint8Array(W * H * 3);

function px(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  fb[i] = c[0];
  fb[i + 1] = c[1];
  fb[i + 2] = c[2];
}
function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(W, x + w);
  const y1 = Math.min(H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * W + x0) * 3;
    for (let xx = x0; xx < x1; xx++) {
      fb[i] = c[0];
      fb[i + 1] = c[1];
      fb[i + 2] = c[2];
      i += 3;
    }
  }
}
function hline(x: number, y: number, w: number, c: RGB): void {
  fillRect(x, y, w, 1, c);
}
function vline(x: number, y: number, h: number, c: RGB): void {
  fillRect(x, y, 1, h, c);
}
function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  for (let i = 0; i <= n; i++) {
    px(Math.round(x0 + (dx * i) / n), Math.round(y0 + (dy * i) / n), c);
  }
}
function circle(cx: number, cy: number, r: number, c: RGB, filled = true): void {
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const d = Math.sqrt(x * x + y * y);
      if (filled ? d <= r : d <= r && d >= r - 1) px(cx + x, cy + y, c);
    }
  }
}
function tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minX = Math.min(x0, x1, x2);
  const maxX = Math.max(x0, x1, x2);
  const minY = Math.min(y0, y1, y2);
  const maxY = Math.max(y0, y1, y2);
  const d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (d === 0) return;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const a = ((x1 - x) * (y2 - y) - (y1 - y) * (x2 - x)) / d;
      const b = ((x2 - x) * (y0 - y) - (y2 - y) * (x0 - x)) / d;
      const g = 1 - a - b;
      if (a >= 0 && b >= 0 && g >= 0) px(x, y, c);
    }
  }
}
function ring(cx: number, cy: number, r: number, c: RGB): void {
  circle(cx, cy, r, c, false);
}
function mix(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}
function shade(c: RGB, f: number): RGB {
  return [Math.round(c[0] * f), Math.round(c[1] * f), Math.round(c[2] * f)];
}

// ---------------------------------------------------------------------------
// Palette — newsprint front page: paper, ink, red lead, region colours.
// ---------------------------------------------------------------------------
const PAPER: RGB = [248, 244, 232];
const PAPER2: RGB = [240, 234, 216];
const INK: RGB = [22, 24, 30];
const INKSOFT: RGB = [58, 60, 68];
const RED: RGB = [178, 34, 28];
const REDSOFT: RGB = [214, 90, 78];
const GOLD: RGB = [198, 148, 42];
const BLUE: RGB = [28, 68, 128];
const BLUELT: RGB = [84, 128, 186];
const TEAL: RGB = [18, 110, 108];
const GREEN: RGB = [46, 120, 58];
const ORANGE: RGB = [214, 106, 24];
const PURPLE: RGB = [104, 64, 140];
const BROWN: RGB = [122, 84, 52];
const GREY: RGB = [150, 148, 140];
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [12, 12, 14];
const SKY: RGB = [158, 196, 226];
const SKYDARK: RGB = [96, 140, 188];
const SAND: RGB = [222, 196, 148];
const SEA: RGB = [34, 96, 130];
const LEAF: RGB = [96, 150, 72];

const REGION_COLORS: Record<string, RGB> = {
  'N AMERICA': [28, 68, 128],
  'S AMERICA': [46, 120, 58],
  EUROPE: [104, 64, 140],
  'M EAST': [178, 34, 28],
  AFRICA: [214, 106, 24],
  'S ASIA': [198, 148, 42],
  'E ASIA': [18, 110, 108],
  'SE ASIA': [34, 96, 130],
  OCEANIA: [96, 150, 72],
  SPACE: [58, 58, 78],
};

// ---------------------------------------------------------------------------
// 5x7 pixel font. Each glyph: 7 rows, each a 5-bit mask (bit 4 = leftmost).
// Lowercase maps to uppercase. ● and ◐ are drawn as shapes, not glyphs.
// ---------------------------------------------------------------------------
const FONT: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 0x0c, 0x0c],
  ',': [0, 0, 0, 0, 0x0c, 0x04, 0x08],
  ':': [0, 0x0c, 0x0c, 0, 0x0c, 0x0c, 0],
  ';': [0, 0x0c, 0x0c, 0, 0x0c, 0x04, 0x08],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0, 0x04],
  '?': [0x0e, 0x11, 0x01, 0x06, 0x04, 0, 0x04],
  "'": [0x04, 0x04, 0x08, 0, 0, 0, 0],
  '"': [0x0a, 0x0a, 0, 0, 0, 0, 0],
  '-': [0, 0, 0, 0x0e, 0, 0, 0],
  '/': [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  '%': [0x19, 0x1a, 0x02, 0x04, 0x08, 0x0b, 0x13],
  '+': [0, 0x04, 0x04, 0x0e, 0x04, 0x04, 0],
  '=': [0, 0, 0x1f, 0, 0x1f, 0, 0],
  '&': [0x0c, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0d],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '[': [0x0e, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0e],
  ']': [0x0e, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0e],
  '*': [0, 0x15, 0x0e, 0x15, 0, 0, 0],
  '#': [0x0a, 0x0a, 0x1f, 0x0a, 0x1f, 0x0a, 0x0a],
  $: [0x04, 0x0f, 0x14, 0x0e, 0x05, 0x1e, 0x04],
  '@': [0x0e, 0x11, 0x17, 0x15, 0x16, 0x10, 0x0e],
  _: [0, 0, 0, 0, 0, 0, 0x1f],
  '<': [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02],
  '>': [0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08],
  '^': [0x04, 0x0a, 0x11, 0, 0, 0, 0],
  '~': [0, 0, 0x09, 0x16, 0, 0, 0],
  '·': [0, 0, 0, 0x0c, 0x0c, 0, 0],
};

function glyph(ch: string): number[] {
  if (ch >= 'a' && ch <= 'z') ch = ch.toUpperCase();
  return FONT[ch] ?? FONT['?'];
}
function drawGlyph(x: number, y: number, s: number, ch: string, c: RGB): void {
  if (ch === '●') {
    circle(x + Math.floor(2.5 * s), y + Math.floor(3 * s), Math.max(2, Math.floor(2.2 * s)), c);
    return;
  }
  if (ch === '◐') {
    circle(x + Math.floor(2.5 * s), y + Math.floor(3 * s), Math.max(2, Math.floor(2.2 * s)), c, false);
    fillRect(x + Math.floor(2.5 * s), y + Math.floor(s), Math.max(1, Math.floor(2.2 * s)), Math.floor(5 * s), c);
    return;
  }
  const g = glyph(ch);
  for (let r = 0; r < 7; r++) {
    for (let col = 0; col < 5; col++) {
      if (g[r] & (1 << (4 - col))) fillRect(x + col * s, y + r * s, s, s, c);
    }
  }
}
function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}
function drawText(x: number, y: number, scale: number, s: string, c: RGB): number {
  let cx = x;
  for (const ch of s) {
    drawGlyph(cx, y, scale, ch, c);
    cx += 6 * scale;
  }
  return cx;
}
function drawTextCentered(x: number, y: number, w: number, scale: number, s: string, c: RGB): void {
  drawText(x + Math.max(0, Math.floor((w - textWidth(s, scale)) / 2)), y, scale, s, c);
}
// Word-wrap a string into lines of at most maxChars, breaking on spaces.
function wrap(s: string, maxChars: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur === '') cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}
// Draw wrapped text, returns y after the last line. lineH in px.
function drawWrapped(x: number, y: number, scale: number, maxChars: number, lineH: number, s: string, c: RGB, maxLines = 99): number {
  const lines = wrap(s, maxChars).slice(0, maxLines);
  for (let i = 0; i < lines.length; i++) drawText(x, y + i * lineH, scale, lines[i], c);
  return y + lines.length * lineH;
}

// ---------------------------------------------------------------------------
// Scenes — small hand-drawn vector vignettes, one per story kind.
// Each draws inside rect (x, y, w, h). Deterministic; uses only the rect.
// ---------------------------------------------------------------------------
function sceneSky(x: number, y: number, w: number, h: number, c: RGB): void {
  fillRect(x, y, w, h, c);
}
function sceneBallot(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKY);
  fillRect(x, y + h - 8, w, 8, LEAF);
  fillRect(x + Math.floor(w * 0.18), y + Math.floor(h * 0.3), Math.floor(w * 0.5), Math.floor(h * 0.55), BLUE);
  fillRect(x + Math.floor(w * 0.18), y + Math.floor(h * 0.22), Math.floor(w * 0.5), 4, INK);
  fillRect(x + Math.floor(w * 0.72), y + Math.floor(h * 0.18), Math.floor(w * 0.16), Math.floor(h * 0.3), PAPER);
  line(x + Math.floor(w * 0.74), y + Math.floor(h * 0.32), x + Math.floor(w * 0.78), y + Math.floor(h * 0.42), RED);
  line(x + Math.floor(w * 0.78), y + Math.floor(h * 0.42), x + Math.floor(w * 0.86), y + Math.floor(h * 0.2), RED);
  fillRect(x + Math.floor(w * 0.3), y + Math.floor(h * 0.5), Math.floor(w * 0.26), 3, WHITE);
}
function sceneBlast(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [52, 48, 52]);
  const cx = x + Math.floor(w * 0.5);
  const cy = y + Math.floor(h * 0.62);
  circle(cx, cy, Math.floor(h * 0.34), ORANGE);
  circle(cx, cy, Math.floor(h * 0.2), GOLD);
  circle(cx, cy, Math.floor(h * 0.1), WHITE);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    line(cx, cy, cx + Math.round(Math.cos(a) * w * 0.42), cy + Math.round(Math.sin(a) * h * 0.42), REDSOFT);
  }
  fillRect(x, y + h - 6, w, 6, BLACK);
  fillRect(x + 3, y + h - 14, Math.floor(w * 0.3), 8, INKSOFT);
  fillRect(x + Math.floor(w * 0.6), y + h - 12, Math.floor(w * 0.28), 6, INKSOFT);
}
function sceneQuake(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKYDARK);
  fillRect(x, y + Math.floor(h * 0.55), w, Math.floor(h * 0.45), SAND);
  // cracked ground
  line(x + Math.floor(w * 0.1), y + Math.floor(h * 0.55), x + Math.floor(w * 0.35), y + h - 2, INK);
  line(x + Math.floor(w * 0.35), y + h - 2, x + Math.floor(w * 0.5), y + Math.floor(h * 0.75), INK);
  line(x + Math.floor(w * 0.5), y + Math.floor(h * 0.75), x + Math.floor(w * 0.75), y + h - 2, INK);
  // leaning buildings
  fillRect(x + Math.floor(w * 0.08), y + Math.floor(h * 0.28), Math.floor(w * 0.2), Math.floor(h * 0.34), INKSOFT);
  fillRect(x + Math.floor(w * 0.62), y + Math.floor(h * 0.2), Math.floor(w * 0.22), Math.floor(h * 0.42), BROWN);
  fillRect(x + Math.floor(w * 0.66), y + Math.floor(h * 0.26), 4, 4, GOLD);
  fillRect(x + Math.floor(w * 0.66), y + Math.floor(h * 0.4), 4, 4, GOLD);
  // wave lines
  for (let i = 0; i < 3; i++) {
    const yy = y + Math.floor(h * 0.12) + i * 5;
    line(x + 4, yy, x + w - 4, yy + 3, WHITE);
  }
}
function sceneCloud(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [24, 32, 48]);
  // server racks
  for (let i = 0; i < 3; i++) {
    const bx = x + Math.floor(w * (0.12 + i * 0.28));
    fillRect(bx, y + Math.floor(h * 0.2), Math.floor(w * 0.2), Math.floor(h * 0.62), INKSOFT);
    for (let j = 0; j < 3; j++) {
      fillRect(bx + 3, y + Math.floor(h * 0.26) + j * Math.floor(h * 0.18), Math.floor(w * 0.2) - 6, 3, i === 1 ? RED : TEAL);
    }
  }
  // cloud with crack
  circle(x + Math.floor(w * 0.68), y + Math.floor(h * 0.3), Math.floor(h * 0.18), WHITE);
  circle(x + Math.floor(w * 0.8), y + Math.floor(h * 0.32), Math.floor(h * 0.14), WHITE);
  fillRect(x + Math.floor(w * 0.6), y + Math.floor(h * 0.32), Math.floor(w * 0.3), Math.floor(h * 0.12), WHITE);
  line(x + Math.floor(w * 0.72), y + Math.floor(h * 0.22), x + Math.floor(w * 0.76), y + Math.floor(h * 0.4), RED);
  line(x + Math.floor(w * 0.76), y + Math.floor(h * 0.4), x + Math.floor(w * 0.7), y + Math.floor(h * 0.5), RED);
}
function sceneSchool(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKY);
  fillRect(x, y + h - 8, w, 8, LEAF);
  fillRect(x + Math.floor(w * 0.15), y + Math.floor(h * 0.35), Math.floor(w * 0.7), Math.floor(h * 0.5), PAPER);
  tri(x + Math.floor(w * 0.1), y + Math.floor(h * 0.38), x + Math.floor(w * 0.5), y + Math.floor(h * 0.08), x + Math.floor(w * 0.9), y + Math.floor(h * 0.38), RED);
  fillRect(x + Math.floor(w * 0.42), y + Math.floor(h * 0.55), Math.floor(w * 0.16), Math.floor(h * 0.3), BROWN);
  fillRect(x + Math.floor(w * 0.22), y + Math.floor(h * 0.45), Math.floor(w * 0.12), Math.floor(h * 0.14), BLUE);
  fillRect(x + Math.floor(w * 0.66), y + Math.floor(h * 0.45), Math.floor(w * 0.12), Math.floor(h * 0.14), BLUE);
  // smoke
  circle(x + Math.floor(w * 0.8), y + Math.floor(h * 0.18), Math.floor(h * 0.1), GREY);
  circle(x + Math.floor(w * 0.86), y + Math.floor(h * 0.1), Math.floor(h * 0.08), GREY);
}
function sceneVote(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [196, 224, 240]);
  fillRect(x, y + h - 8, w, 8, LEAF);
  // ballot box + rising sun flag colours
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.32), Math.floor(w * 0.42), Math.floor(h * 0.52), RED);
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.24), Math.floor(w * 0.42), 4, INK);
  circle(x + Math.floor(w * 0.41), y + Math.floor(h * 0.55), Math.floor(h * 0.14), WHITE);
  fillRect(x + Math.floor(w * 0.68), y + Math.floor(h * 0.15), Math.floor(w * 0.2), Math.floor(h * 0.34), PAPER);
  line(x + Math.floor(w * 0.7), y + Math.floor(h * 0.3), x + Math.floor(w * 0.76), y + Math.floor(h * 0.4), BLUE);
  line(x + Math.floor(w * 0.76), y + Math.floor(h * 0.4), x + Math.floor(w * 0.86), y + Math.floor(h * 0.18), BLUE);
}
function sceneDrone(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [38, 44, 66]);
  // moon
  circle(x + Math.floor(w * 0.82), y + Math.floor(h * 0.2), Math.floor(h * 0.12), GOLD);
  // drone silhouettes
  for (let i = 0; i < 3; i++) {
    const dx = x + Math.floor(w * (0.15 + i * 0.26));
    const dy = y + Math.floor(h * (0.25 + i * 0.16));
    fillRect(dx, dy, Math.floor(w * 0.16), 4, WHITE);
    fillRect(dx + Math.floor(w * 0.06), dy - 3, 4, 10, WHITE);
    circle(dx + Math.floor(w * 0.08), dy + 8, 2, RED);
  }
  // ground flash
  fillRect(x, y + h - 6, w, 6, BLACK);
  circle(x + Math.floor(w * 0.3), y + h - 8, 5, ORANGE);
}
function sceneShip(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKY);
  fillRect(x, y + Math.floor(h * 0.6), w, Math.floor(h * 0.4), SEA);
  // hull
  fillRect(x + Math.floor(w * 0.12), y + Math.floor(h * 0.42), Math.floor(w * 0.7), Math.floor(h * 0.2), INK);
  fillRect(x + Math.floor(w * 0.3), y + Math.floor(h * 0.28), Math.floor(w * 0.3), Math.floor(h * 0.14), INKSOFT);
  fillRect(x + Math.floor(w * 0.42), y + Math.floor(h * 0.14), 3, Math.floor(h * 0.16), INK);
  // waves
  for (let i = 0; i < 3; i++) {
    line(x + Math.floor(w * 0.08) + i * 6, y + Math.floor(h * 0.7) + i * 4, x + Math.floor(w * 0.3) + i * 6, y + Math.floor(h * 0.72) + i * 4, WHITE);
  }
  // smoke from stack
  circle(x + Math.floor(w * 0.72), y + Math.floor(h * 0.3), 4, GREY);
  circle(x + Math.floor(w * 0.78), y + Math.floor(h * 0.24), 3, GREY);
}
function sceneTanker(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [232, 160, 110]);
  fillRect(x, y + Math.floor(h * 0.62), w, Math.floor(h * 0.38), SEA);
  fillRect(x + Math.floor(w * 0.1), y + Math.floor(h * 0.45), Math.floor(w * 0.75), Math.floor(h * 0.18), RED);
  fillRect(x + Math.floor(w * 0.62), y + Math.floor(h * 0.3), Math.floor(w * 0.16), Math.floor(h * 0.16), PAPER);
  // fireball
  circle(x + Math.floor(w * 0.3), y + Math.floor(h * 0.3), Math.floor(h * 0.18), ORANGE);
  circle(x + Math.floor(w * 0.3), y + Math.floor(h * 0.3), Math.floor(h * 0.1), GOLD);
  circle(x + Math.floor(w * 0.3), y + Math.floor(h * 0.3), Math.floor(h * 0.05), WHITE);
}
function sceneClinic(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, PAPER2);
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.25), Math.floor(w * 0.6), Math.floor(h * 0.55), WHITE);
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.25), Math.floor(w * 0.6), 5, RED);
  // cross
  fillRect(x + Math.floor(w * 0.44), y + Math.floor(h * 0.38), Math.floor(w * 0.12), Math.floor(h * 0.3), RED);
  fillRect(x + Math.floor(w * 0.36), y + Math.floor(h * 0.46), Math.floor(w * 0.28), Math.floor(h * 0.12), RED);
  // two candles / memorial
  fillRect(x + Math.floor(w * 0.3), y + Math.floor(h * 0.82), 3, 6, GOLD);
  fillRect(x + Math.floor(w * 0.62), y + Math.floor(h * 0.82), 3, 6, GOLD);
}
function scenePodium(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [210, 208, 196]);
  fillRect(x, y + h - 8, w, 8, BROWN);
  // podium + two figures
  fillRect(x + Math.floor(w * 0.35), y + Math.floor(h * 0.45), Math.floor(w * 0.3), Math.floor(h * 0.4), INK);
  circle(x + Math.floor(w * 0.3), y + Math.floor(h * 0.3), Math.floor(h * 0.1), INKSOFT);
  circle(x + Math.floor(w * 0.7), y + Math.floor(h * 0.3), Math.floor(h * 0.1), BLUE);
  fillRect(x + Math.floor(w * 0.26), y + Math.floor(h * 0.42), Math.floor(w * 0.08), Math.floor(h * 0.2), INKSOFT);
  fillRect(x + Math.floor(w * 0.66), y + Math.floor(h * 0.42), Math.floor(w * 0.08), Math.floor(h * 0.2), BLUE);
  // handshake arc
  line(x + Math.floor(w * 0.34), y + Math.floor(h * 0.5), x + Math.floor(w * 0.5), y + Math.floor(h * 0.44), INK);
  line(x + Math.floor(w * 0.5), y + Math.floor(h * 0.44), x + Math.floor(w * 0.66), y + Math.floor(h * 0.5), INK);
}
function sceneProtest(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [226, 214, 190]);
  fillRect(x, y + h - 8, w, 8, INKSOFT);
  // crowd heads + placards
  for (let i = 0; i < 4; i++) {
    const hx = x + Math.floor(w * (0.12 + i * 0.22));
    circle(hx, y + Math.floor(h * 0.55), Math.floor(h * 0.09), i % 2 ? BROWN : INKSOFT);
    fillRect(hx - Math.floor(w * 0.06), y + Math.floor(h * 0.66), Math.floor(w * 0.12), Math.floor(h * 0.2), i % 2 ? BLUE : RED);
  }
  fillRect(x + Math.floor(w * 0.55), y + Math.floor(h * 0.12), Math.floor(w * 0.34), Math.floor(h * 0.26), PAPER);
  fillRect(x + Math.floor(w * 0.58), y + Math.floor(h * 0.18), Math.floor(w * 0.28), 2, RED);
  fillRect(x + Math.floor(w * 0.58), y + Math.floor(h * 0.26), Math.floor(w * 0.28), 2, INK);
  line(x + Math.floor(w * 0.72), y + Math.floor(h * 0.38), x + Math.floor(w * 0.72), y + Math.floor(h * 0.6), INK);
}
function sceneCourt(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [216, 210, 196]);
  fillRect(x, y + h - 8, w, 8, BROWN);
  // columns
  for (let i = 0; i < 3; i++) {
    fillRect(x + Math.floor(w * (0.14 + i * 0.3)), y + Math.floor(h * 0.25), Math.floor(w * 0.1), Math.floor(h * 0.55), PAPER);
  }
  fillRect(x + Math.floor(w * 0.08), y + Math.floor(h * 0.15), Math.floor(w * 0.84), Math.floor(h * 0.12), INK);
  // scales
  line(x + Math.floor(w * 0.5), y + Math.floor(h * 0.3), x + Math.floor(w * 0.5), y + Math.floor(h * 0.62), GOLD);
  line(x + Math.floor(w * 0.38), y + Math.floor(h * 0.34), x + Math.floor(w * 0.62), y + Math.floor(h * 0.34), GOLD);
  tri(x + Math.floor(w * 0.32), y + Math.floor(h * 0.36), x + Math.floor(w * 0.44), y + Math.floor(h * 0.36), x + Math.floor(w * 0.38), y + Math.floor(h * 0.5), GOLD);
  tri(x + Math.floor(w * 0.56), y + Math.floor(h * 0.36), x + Math.floor(w * 0.68), y + Math.floor(h * 0.36), x + Math.floor(w * 0.62), y + Math.floor(h * 0.5), GOLD);
}
function sceneOil(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKY);
  fillRect(x, y + Math.floor(h * 0.6), w, Math.floor(h * 0.4), SEA);
  // derrick
  line(x + Math.floor(w * 0.3), y + Math.floor(h * 0.6), x + Math.floor(w * 0.42), y + Math.floor(h * 0.12), INK);
  line(x + Math.floor(w * 0.55), y + Math.floor(h * 0.6), x + Math.floor(w * 0.42), y + Math.floor(h * 0.12), INK);
  line(x + Math.floor(w * 0.36), y + Math.floor(h * 0.42), x + Math.floor(w * 0.5), y + Math.floor(h * 0.42), INK);
  line(x + Math.floor(w * 0.33), y + Math.floor(h * 0.52), x + Math.floor(w * 0.53), y + Math.floor(h * 0.52), INK);
  // flame
  circle(x + Math.floor(w * 0.42), y + Math.floor(h * 0.1), 4, ORANGE);
  // droplet
  circle(x + Math.floor(w * 0.75), y + Math.floor(h * 0.3), 5, BLACK);
  tri(x + Math.floor(w * 0.7), y + Math.floor(h * 0.3), x + Math.floor(w * 0.8), y + Math.floor(h * 0.3), x + Math.floor(w * 0.75), y + Math.floor(h * 0.2), BLACK);
}
function sceneCyber(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [20, 26, 40]);
  // terminal window
  fillRect(x + Math.floor(w * 0.12), y + Math.floor(h * 0.2), Math.floor(w * 0.76), Math.floor(h * 0.6), [10, 14, 22]);
  fillRect(x + Math.floor(w * 0.12), y + Math.floor(h * 0.2), Math.floor(w * 0.76), 5, RED);
  fillRect(x + Math.floor(w * 0.18), y + Math.floor(h * 0.34), Math.floor(w * 0.3), 3, GREEN);
  fillRect(x + Math.floor(w * 0.18), y + Math.floor(h * 0.46), Math.floor(w * 0.5), 3, TEAL);
  fillRect(x + Math.floor(w * 0.18), y + Math.floor(h * 0.58), Math.floor(w * 0.4), 3, ORANGE);
  fillRect(x + Math.floor(w * 0.6), y + Math.floor(h * 0.66), 6, 3, WHITE);
  // lock
  fillRect(x + Math.floor(w * 0.7), y + Math.floor(h * 0.55), Math.floor(w * 0.16), Math.floor(h * 0.18), GOLD);
  ring(x + Math.floor(w * 0.78), y + Math.floor(h * 0.52), 4, GOLD);
}
function sceneCrowd(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [206, 196, 176]);
  fillRect(x, y + h - 8, w, 8, INKSOFT);
  for (let i = 0; i < 5; i++) {
    const hx = x + Math.floor(w * (0.1 + i * 0.18));
    circle(hx, y + Math.floor(h * 0.5), Math.floor(h * 0.09), [120 + i * 12, 90, 60]);
    fillRect(hx - Math.floor(w * 0.05), y + Math.floor(h * 0.62), Math.floor(w * 0.1), Math.floor(h * 0.24), i % 2 ? TEAL : PURPLE);
  }
  fillRect(x + Math.floor(w * 0.7), y + Math.floor(h * 0.1), Math.floor(w * 0.22), Math.floor(h * 0.24), RED);
  fillRect(x + Math.floor(w * 0.73), y + Math.floor(h * 0.16), Math.floor(w * 0.16), 2, WHITE);
  fillRect(x + Math.floor(w * 0.73), y + Math.floor(h * 0.22), Math.floor(w * 0.16), 2, WHITE);
}
function sceneHelmet(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [232, 220, 196]);
  fillRect(x, y + h - 8, w, 8, SAND);
  // soldier silhouette + helmet
  circle(x + Math.floor(w * 0.5), y + Math.floor(h * 0.32), Math.floor(h * 0.16), GREEN);
  fillRect(x + Math.floor(w * 0.36), y + Math.floor(h * 0.3), Math.floor(w * 0.28), Math.floor(h * 0.08), GREEN);
  fillRect(x + Math.floor(w * 0.38), y + Math.floor(h * 0.5), Math.floor(w * 0.24), Math.floor(h * 0.32), GREEN);
  line(x + Math.floor(w * 0.62), y + Math.floor(h * 0.55), x + Math.floor(w * 0.85), y + Math.floor(h * 0.4), INK);
  // flag
  fillRect(x + Math.floor(w * 0.1), y + Math.floor(h * 0.15), Math.floor(w * 0.18), Math.floor(h * 0.12), BLUE);
  fillRect(x + Math.floor(w * 0.1), y + Math.floor(h * 0.15), 2, Math.floor(h * 0.5), INK);
}
function sceneFlag(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKY);
  fillRect(x, y + h - 8, w, 8, LEAF);
  // flagpole + green/yellow flag
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.12), 3, Math.floor(h * 0.7), INK);
  fillRect(x + Math.floor(w * 0.22), y + Math.floor(h * 0.12), Math.floor(w * 0.55), Math.floor(h * 0.3), GREEN);
  tri(x + Math.floor(w * 0.22), y + Math.floor(h * 0.12), x + Math.floor(w * 0.77), y + Math.floor(h * 0.27), x + Math.floor(w * 0.22), y + Math.floor(h * 0.42), GOLD);
  circle(x + Math.floor(w * 0.42), y + Math.floor(h * 0.27), 4, BLUE);
}
function sceneMegaphone(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [224, 216, 200]);
  fillRect(x, y + h - 8, w, 8, INKSOFT);
  // megaphone
  tri(x + Math.floor(w * 0.2), y + Math.floor(h * 0.35), x + Math.floor(w * 0.2), y + Math.floor(h * 0.6), x + Math.floor(w * 0.62), y + Math.floor(h * 0.2), RED);
  tri(x + Math.floor(w * 0.2), y + Math.floor(h * 0.35), x + Math.floor(w * 0.2), y + Math.floor(h * 0.6), x + Math.floor(w * 0.62), y + Math.floor(h * 0.75), RED);
  fillRect(x + Math.floor(w * 0.62), y + Math.floor(h * 0.2), 4, Math.floor(h * 0.55), INK);
  fillRect(x + Math.floor(w * 0.14), y + Math.floor(h * 0.45), Math.floor(w * 0.1), Math.floor(h * 0.3), INK);
  // sound arcs
  for (let i = 0; i < 2; i++) {
    const r = Math.floor(h * (0.18 + i * 0.12));
    circle(x + Math.floor(w * 0.7), y + Math.floor(h * 0.47), r, ORANGE, false);
  }
}
function sceneFactory(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [210, 200, 180]);
  fillRect(x, y + h - 8, w, 8, INKSOFT);
  fillRect(x + Math.floor(w * 0.1), y + Math.floor(h * 0.4), Math.floor(w * 0.55), Math.floor(h * 0.42), INKSOFT);
  fillRect(x + Math.floor(w * 0.65), y + Math.floor(h * 0.2), Math.floor(w * 0.1), Math.floor(h * 0.62), BROWN);
  fillRect(x + Math.floor(w * 0.18), y + Math.floor(h * 0.5), Math.floor(w * 0.1), Math.floor(h * 0.12), GOLD);
  fillRect(x + Math.floor(w * 0.36), y + Math.floor(h * 0.5), Math.floor(w * 0.1), Math.floor(h * 0.12), GOLD);
  circle(x + Math.floor(w * 0.7), y + Math.floor(h * 0.14), 4, GREY);
  circle(x + Math.floor(w * 0.74), y + Math.floor(h * 0.08), 3, GREY);
  // stop sign
  circle(x + Math.floor(w * 0.82), y + Math.floor(h * 0.55), 6, RED);
  fillRect(x + Math.floor(w * 0.78), y + Math.floor(h * 0.54), 8, 2, WHITE);
}
function sceneYen(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [238, 228, 210]);
  // rising sun disc
  circle(x + Math.floor(w * 0.5), y + Math.floor(h * 0.45), Math.floor(h * 0.28), RED);
  // rays
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    line(
      x + Math.floor(w * 0.5) + Math.round(Math.cos(a) * h * 0.3),
      y + Math.floor(h * 0.45) + Math.round(Math.sin(a) * h * 0.3),
      x + Math.floor(w * 0.5) + Math.round(Math.cos(a) * h * 0.42),
      y + Math.floor(h * 0.45) + Math.round(Math.sin(a) * h * 0.42),
      REDSOFT,
    );
  }
  fillRect(x + Math.floor(w * 0.35), y + Math.floor(h * 0.32), Math.floor(w * 0.3), 4, WHITE);
  fillRect(x + Math.floor(w * 0.35), y + Math.floor(h * 0.45), Math.floor(w * 0.3), 4, WHITE);
  line(x + Math.floor(w * 0.5), y + Math.floor(h * 0.28), x + Math.floor(w * 0.5), y + Math.floor(h * 0.62), WHITE);
}
function sceneParade(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKY);
  fillRect(x, y + h - 8, w, 8, INKSOFT);
  // balloons
  circle(x + Math.floor(w * 0.3), y + Math.floor(h * 0.3), Math.floor(h * 0.16), RED);
  circle(x + Math.floor(w * 0.62), y + Math.floor(h * 0.24), Math.floor(h * 0.13), GOLD);
  circle(x + Math.floor(w * 0.85), y + Math.floor(h * 0.36), Math.floor(h * 0.11), BLUE);
  line(x + Math.floor(w * 0.3), y + Math.floor(h * 0.46), x + Math.floor(w * 0.3), y + Math.floor(h * 0.7), INK);
  line(x + Math.floor(w * 0.62), y + Math.floor(h * 0.37), x + Math.floor(w * 0.62), y + Math.floor(h * 0.7), INK);
  // crowd
  for (let i = 0; i < 4; i++) circle(x + Math.floor(w * (0.15 + i * 0.22)), y + Math.floor(h * 0.82), 4, INKSOFT);
}
function sceneCart(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [240, 228, 200]);
  // shopping cart
  line(x + Math.floor(w * 0.15), y + Math.floor(h * 0.3), x + Math.floor(w * 0.75), y + Math.floor(h * 0.3), INK);
  line(x + Math.floor(w * 0.15), y + Math.floor(h * 0.3), x + Math.floor(w * 0.25), y + Math.floor(h * 0.65), INK);
  line(x + Math.floor(w * 0.75), y + Math.floor(h * 0.3), x + Math.floor(w * 0.65), y + Math.floor(h * 0.65), INK);
  line(x + Math.floor(w * 0.25), y + Math.floor(h * 0.65), x + Math.floor(w * 0.65), y + Math.floor(h * 0.65), INK);
  for (let i = 0; i < 3; i++) line(x + Math.floor(w * (0.25 + i * 0.15)), y + Math.floor(h * 0.32), x + Math.floor(w * (0.3 + i * 0.14)), y + Math.floor(h * 0.63), INKSOFT);
  circle(x + Math.floor(w * 0.32), y + Math.floor(h * 0.75), 4, INK);
  circle(x + Math.floor(w * 0.58), y + Math.floor(h * 0.75), 4, INK);
  // tag
  fillRect(x + Math.floor(w * 0.68), y + Math.floor(h * 0.12), Math.floor(w * 0.22), Math.floor(h * 0.2), RED);
  fillRect(x + Math.floor(w * 0.72), y + Math.floor(h * 0.16), Math.floor(w * 0.14), 2, WHITE);
}
function sceneChart(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [232, 238, 226]);
  // axes
  line(x + Math.floor(w * 0.12), y + Math.floor(h * 0.15), x + Math.floor(w * 0.12), y + Math.floor(h * 0.8), INK);
  line(x + Math.floor(w * 0.12), y + Math.floor(h * 0.8), x + Math.floor(w * 0.88), y + Math.floor(h * 0.8), INK);
  // rising line
  line(x + Math.floor(w * 0.15), y + Math.floor(h * 0.65), x + Math.floor(w * 0.35), y + Math.floor(h * 0.55), GREEN);
  line(x + Math.floor(w * 0.35), y + Math.floor(h * 0.55), x + Math.floor(w * 0.5), y + Math.floor(h * 0.6), GREEN);
  line(x + Math.floor(w * 0.5), y + Math.floor(h * 0.6), x + Math.floor(w * 0.7), y + Math.floor(h * 0.3), GREEN);
  line(x + Math.floor(w * 0.7), y + Math.floor(h * 0.3), x + Math.floor(w * 0.88), y + Math.floor(h * 0.18), GREEN);
  // arrow head
  tri(x + Math.floor(w * 0.82), y + Math.floor(h * 0.12), x + Math.floor(w * 0.9), y + Math.floor(h * 0.2), x + Math.floor(w * 0.82), y + Math.floor(h * 0.24), GREEN);
  // bars
  for (let i = 0; i < 4; i++) {
    fillRect(x + Math.floor(w * (0.2 + i * 0.17)), y + Math.floor(h * (0.72 - i * 0.08)), Math.floor(w * 0.08), Math.floor(h * (0.08 + i * 0.08)), BLUELT);
  }
}
function scenePlane(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKY);
  // plane silhouette descending
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.4), Math.floor(w * 0.55), Math.floor(h * 0.1), INK);
  tri(x + Math.floor(w * 0.75), y + Math.floor(h * 0.4), x + Math.floor(w * 0.9), y + Math.floor(h * 0.45), x + Math.floor(w * 0.75), y + Math.floor(h * 0.5), INK);
  tri(x + Math.floor(w * 0.35), y + Math.floor(h * 0.4), x + Math.floor(w * 0.5), y + Math.floor(h * 0.2), x + Math.floor(w * 0.55), y + Math.floor(h * 0.4), INKSOFT);
  tri(x + Math.floor(w * 0.45), y + Math.floor(h * 0.5), x + Math.floor(w * 0.6), y + Math.floor(h * 0.68), x + Math.floor(w * 0.62), y + Math.floor(h * 0.5), INKSOFT);
  // runway
  fillRect(x, y + Math.floor(h * 0.78), w, 4, INKSOFT);
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.78), 8, 2, WHITE);
  fillRect(x + Math.floor(w * 0.5), y + Math.floor(h * 0.78), 8, 2, WHITE);
  // down arrow
  line(x + Math.floor(w * 0.85), y + Math.floor(h * 0.15), x + Math.floor(w * 0.85), y + Math.floor(h * 0.4), RED);
  tri(x + Math.floor(w * 0.8), y + Math.floor(h * 0.4), x + Math.floor(w * 0.9), y + Math.floor(h * 0.4), x + Math.floor(w * 0.85), y + Math.floor(h * 0.52), RED);
}
function sceneBank(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [226, 222, 208]);
  fillRect(x, y + h - 8, w, 8, BROWN);
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.3), Math.floor(w * 0.6), Math.floor(h * 0.5), PAPER);
  tri(x + Math.floor(w * 0.14), y + Math.floor(h * 0.32), x + Math.floor(w * 0.5), y + Math.floor(h * 0.08), x + Math.floor(w * 0.86), y + Math.floor(h * 0.32), INK);
  for (let i = 0; i < 3; i++) fillRect(x + Math.floor(w * (0.26 + i * 0.18)), y + Math.floor(h * 0.42), Math.floor(w * 0.07), Math.floor(h * 0.3), INKSOFT);
  // closed sign
  fillRect(x + Math.floor(w * 0.42), y + Math.floor(h * 0.55), Math.floor(w * 0.16), Math.floor(h * 0.12), RED);
  fillRect(x + Math.floor(w * 0.44), y + Math.floor(h * 0.58), Math.floor(w * 0.12), 2, WHITE);
}
function sceneVirus(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [238, 226, 210]);
  const cx = x + Math.floor(w * 0.5);
  const cy = y + Math.floor(h * 0.5);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    line(cx, cy, cx + Math.round(Math.cos(a) * h * 0.42), cy + Math.round(Math.sin(a) * h * 0.42), RED);
    circle(cx + Math.round(Math.cos(a) * h * 0.42), cy + Math.round(Math.sin(a) * h * 0.42), 3, RED);
  }
  circle(cx, cy, Math.floor(h * 0.24), REDSOFT);
  circle(cx - 4, cy - 4, 3, WHITE);
  circle(cx + 5, cy + 3, 2, WHITE);
}
function sceneTree(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [214, 228, 214]);
  fillRect(x, y + h - 8, w, 8, SAND);
  // pine
  tri(x + Math.floor(w * 0.28), y + Math.floor(h * 0.55), x + Math.floor(w * 0.72), y + Math.floor(h * 0.55), x + Math.floor(w * 0.5), y + Math.floor(h * 0.15), GREEN);
  tri(x + Math.floor(w * 0.22), y + Math.floor(h * 0.75), x + Math.floor(w * 0.78), y + Math.floor(h * 0.75), x + Math.floor(w * 0.5), y + Math.floor(h * 0.35), GREEN);
  fillRect(x + Math.floor(w * 0.45), y + Math.floor(h * 0.75), Math.floor(w * 0.1), Math.floor(h * 0.12), BROWN);
  // ornaments + price tag
  circle(x + Math.floor(w * 0.42), y + Math.floor(h * 0.42), 2, RED);
  circle(x + Math.floor(w * 0.58), y + Math.floor(h * 0.6), 2, GOLD);
  fillRect(x + Math.floor(w * 0.72), y + Math.floor(h * 0.6), Math.floor(w * 0.18), Math.floor(h * 0.14), RED);
  fillRect(x + Math.floor(w * 0.75), y + Math.floor(h * 0.63), Math.floor(w * 0.12), 2, WHITE);
}
function sceneBoat(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, SKY);
  fillRect(x, y + Math.floor(h * 0.6), w, Math.floor(h * 0.4), SEA);
  // small boat
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.45), Math.floor(w * 0.55), Math.floor(h * 0.14), BROWN);
  tri(x + Math.floor(w * 0.2), y + Math.floor(h * 0.45), x + Math.floor(w * 0.75), y + Math.floor(h * 0.45), x + Math.floor(w * 0.5), y + Math.floor(h * 0.58), BROWN);
  // figures
  circle(x + Math.floor(w * 0.35), y + Math.floor(h * 0.36), 3, INK);
  circle(x + Math.floor(w * 0.5), y + Math.floor(h * 0.34), 3, INKSOFT);
  circle(x + Math.floor(w * 0.65), y + Math.floor(h * 0.36), 3, INK);
  // waves
  line(x + 4, y + Math.floor(h * 0.72), x + Math.floor(w * 0.3), y + Math.floor(h * 0.74), WHITE);
  line(x + Math.floor(w * 0.55), y + Math.floor(h * 0.78), x + w - 4, y + Math.floor(h * 0.8), WHITE);
}
function sceneBall(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, LEAF);
  fillRect(x, y + h - 8, w, 8, [70, 110, 50]);
  // pitch lines
  line(x + 4, y + Math.floor(h * 0.5), x + w - 4, y + Math.floor(h * 0.5), WHITE);
  circle(x + Math.floor(w * 0.5), y + Math.floor(h * 0.5), Math.floor(h * 0.16), WHITE, false);
  // ball
  circle(x + Math.floor(w * 0.68), y + Math.floor(h * 0.3), Math.floor(h * 0.14), WHITE);
  fillRect(x + Math.floor(w * 0.64), y + Math.floor(h * 0.26), 4, 4, INK);
  fillRect(x + Math.floor(w * 0.7), y + Math.floor(h * 0.32), 4, 4, INK);
  // goal
  fillRect(x + Math.floor(w * 0.08), y + Math.floor(h * 0.2), Math.floor(w * 0.2), 3, WHITE);
  line(x + Math.floor(w * 0.08), y + Math.floor(h * 0.2), x + Math.floor(w * 0.08), y + Math.floor(h * 0.45), WHITE);
  line(x + Math.floor(w * 0.28), y + Math.floor(h * 0.2), x + Math.floor(w * 0.28), y + Math.floor(h * 0.45), WHITE);
}
function sceneHoop(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [240, 200, 160]);
  fillRect(x, y + h - 8, w, 8, BROWN);
  // backboard + hoop
  fillRect(x + Math.floor(w * 0.6), y + Math.floor(h * 0.12), Math.floor(w * 0.24), Math.floor(h * 0.3), PAPER);
  fillRect(x + Math.floor(w * 0.62), y + Math.floor(h * 0.15), Math.floor(w * 0.2), Math.floor(h * 0.24), INK);
  fillRect(x + Math.floor(w * 0.58), y + Math.floor(h * 0.42), Math.floor(w * 0.14), 3, ORANGE);
  line(x + Math.floor(w * 0.6), y + Math.floor(h * 0.45), x + Math.floor(w * 0.62), y + Math.floor(h * 0.6), WHITE);
  line(x + Math.floor(w * 0.7), y + Math.floor(h * 0.45), x + Math.floor(w * 0.68), y + Math.floor(h * 0.6), WHITE);
  // ball
  circle(x + Math.floor(w * 0.3), y + Math.floor(h * 0.35), Math.floor(h * 0.16), ORANGE);
  line(x + Math.floor(w * 0.18), y + Math.floor(h * 0.35), x + Math.floor(w * 0.42), y + Math.floor(h * 0.35), INK);
  line(x + Math.floor(w * 0.3), y + Math.floor(h * 0.2), x + Math.floor(w * 0.3), y + Math.floor(h * 0.5), INK);
}
function sceneTennis(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [180, 200, 140]);
  fillRect(x, y + Math.floor(h * 0.55), w, Math.floor(h * 0.45), [120, 160, 90]);
  line(x + 4, y + Math.floor(h * 0.55), x + w - 4, y + Math.floor(h * 0.55), WHITE);
  // net
  fillRect(x + Math.floor(w * 0.1), y + Math.floor(h * 0.42), Math.floor(w * 0.8), 3, INK);
  line(x + Math.floor(w * 0.1), y + Math.floor(h * 0.42), x + Math.floor(w * 0.1), y + Math.floor(h * 0.55), INK);
  line(x + Math.floor(w * 0.9), y + Math.floor(h * 0.42), x + Math.floor(w * 0.9), y + Math.floor(h * 0.55), INK);
  // ball + racket
  circle(x + Math.floor(w * 0.72), y + Math.floor(h * 0.25), 5, GOLD);
  circle(x + Math.floor(w * 0.25), y + Math.floor(h * 0.3), Math.floor(h * 0.14), RED);
  line(x + Math.floor(w * 0.25), y + Math.floor(h * 0.44), x + Math.floor(w * 0.32), y + Math.floor(h * 0.62), BROWN);
}
function sceneRace(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [40, 44, 60]);
  // track
  fillRect(x, y + Math.floor(h * 0.55), w, Math.floor(h * 0.3), INKSOFT);
  for (let i = 0; i < 5; i++) fillRect(x + i * Math.floor(w * 0.2) + 4, y + Math.floor(h * 0.68), Math.floor(w * 0.1), 3, WHITE);
  // race car
  fillRect(x + Math.floor(w * 0.2), y + Math.floor(h * 0.38), Math.floor(w * 0.55), Math.floor(h * 0.16), RED);
  fillRect(x + Math.floor(w * 0.35), y + Math.floor(h * 0.26), Math.floor(w * 0.25), Math.floor(h * 0.14), REDSOFT);
  circle(x + Math.floor(w * 0.3), y + Math.floor(h * 0.56), 5, BLACK);
  circle(x + Math.floor(w * 0.65), y + Math.floor(h * 0.56), 5, BLACK);
  // floodlights
  line(x + Math.floor(w * 0.12), y + Math.floor(h * 0.1), x + Math.floor(w * 0.12), y + Math.floor(h * 0.3), WHITE);
  circle(x + Math.floor(w * 0.12), y + Math.floor(h * 0.1), 3, GOLD);
}
function sceneRocket(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [16, 20, 36]);
  // stars
  const rnd = mulberry32(29);
  for (let i = 0; i < 14; i++) {
    px(x + Math.floor(rnd() * w), y + Math.floor(rnd() * h * 0.5), WHITE);
  }
  // rocket
  const rx = x + Math.floor(w * 0.42);
  const ry = y + Math.floor(h * 0.12);
  fillRect(rx, ry, Math.floor(w * 0.16), Math.floor(h * 0.42), WHITE);
  tri(rx, ry, rx + Math.floor(w * 0.16), ry, rx + Math.floor(w * 0.08), ry - Math.floor(h * 0.14), RED);
  tri(rx, ry + Math.floor(h * 0.3), rx, ry + Math.floor(h * 0.48), rx - Math.floor(w * 0.08), ry + Math.floor(h * 0.48), RED);
  tri(rx + Math.floor(w * 0.16), ry + Math.floor(h * 0.3), rx + Math.floor(w * 0.16), ry + Math.floor(h * 0.48), rx + Math.floor(w * 0.24), ry + Math.floor(h * 0.48), RED);
  circle(rx + Math.floor(w * 0.08), ry + Math.floor(h * 0.16), 3, BLUE);
  // flame
  tri(rx + 2, ry + Math.floor(h * 0.54), rx + Math.floor(w * 0.16) - 2, ry + Math.floor(h * 0.54), rx + Math.floor(w * 0.08), ry + Math.floor(h * 0.78), ORANGE);
  tri(rx + 4, ry + Math.floor(h * 0.54), rx + Math.floor(w * 0.16) - 4, ry + Math.floor(h * 0.54), rx + Math.floor(w * 0.08), ry + Math.floor(h * 0.68), GOLD);
}
function sceneGavel(x: number, y: number, w: number, h: number): void {
  sceneSky(x, y, w, h, [216, 210, 196]);
  fillRect(x, y + h - 8, w, 8, BROWN);
  // gavel
  line(x + Math.floor(w * 0.3), y + Math.floor(h * 0.55), x + Math.floor(w * 0.7), y + Math.floor(h * 0.25), BROWN);
  fillRect(x + Math.floor(w * 0.6), y + Math.floor(h * 0.15), Math.floor(w * 0.28), Math.floor(h * 0.16), INK);
  fillRect(x + Math.floor(w * 0.55), y + Math.floor(h * 0.12), 4, Math.floor(h * 0.22), GOLD);
  // sound block
  fillRect(x + Math.floor(w * 0.3), y + Math.floor(h * 0.62), Math.floor(w * 0.3), Math.floor(h * 0.1), INKSOFT);
  // motion lines
  line(x + Math.floor(w * 0.75), y + Math.floor(h * 0.35), x + Math.floor(w * 0.88), y + Math.floor(h * 0.3), ORANGE);
  line(x + Math.floor(w * 0.75), y + Math.floor(h * 0.45), x + Math.floor(w * 0.88), y + Math.floor(h * 0.45), ORANGE);
}
function sceneMap(x: number, y: number, w: number, h: number): void {
  // stylised world map: continents as blobs on a sea background
  sceneSky(x, y, w, h, [168, 200, 224]);
  const land: RGB = [196, 178, 138];
  // N America
  fillRect(x + Math.floor(w * 0.06), y + Math.floor(h * 0.18), Math.floor(w * 0.16), Math.floor(h * 0.22), land);
  fillRect(x + Math.floor(w * 0.1), y + Math.floor(h * 0.1), Math.floor(w * 0.1), Math.floor(h * 0.14), land);
  // S America
  fillRect(x + Math.floor(w * 0.24), y + Math.floor(h * 0.48), Math.floor(w * 0.1), Math.floor(h * 0.28), land);
  // Europe
  fillRect(x + Math.floor(w * 0.46), y + Math.floor(h * 0.14), Math.floor(w * 0.1), Math.floor(h * 0.14), land);
  // Africa
  fillRect(x + Math.floor(w * 0.46), y + Math.floor(h * 0.34), Math.floor(w * 0.12), Math.floor(h * 0.3), land);
  // Asia
  fillRect(x + Math.floor(w * 0.6), y + Math.floor(h * 0.1), Math.floor(w * 0.26), Math.floor(h * 0.26), land);
  fillRect(x + Math.floor(w * 0.66), y + Math.floor(h * 0.38), Math.floor(w * 0.12), Math.floor(h * 0.18), land);
  // Oceania
  fillRect(x + Math.floor(w * 0.84), y + Math.floor(h * 0.62), Math.floor(w * 0.08), Math.floor(h * 0.1), land);
  // pins
  const rnd = mulberry32(1129);
  for (let i = 0; i < 10; i++) {
    const px0 = x + Math.floor(w * (0.08 + rnd() * 0.84));
    const py0 = y + Math.floor(h * (0.12 + rnd() * 0.68));
    circle(px0, py0, 3, RED);
    px(px0, py0, WHITE);
  }
}

const SCENES: Record<string, (x: number, y: number, w: number, h: number) => void> = {
  ballot: sceneBallot,
  blast: sceneBlast,
  quake: sceneQuake,
  cloud: sceneCloud,
  school: sceneSchool,
  vote: sceneVote,
  drone: sceneDrone,
  ship: sceneShip,
  tanker: sceneTanker,
  clinic: sceneClinic,
  podium: scenePodium,
  protest: sceneProtest,
  court: sceneCourt,
  oil: sceneOil,
  cyber: sceneCyber,
  crowd: sceneCrowd,
  helmet: sceneHelmet,
  flag: sceneFlag,
  megaphone: sceneMegaphone,
  factory: sceneFactory,
  yen: sceneYen,
  parade: sceneParade,
  cart: sceneCart,
  chart: sceneChart,
  plane: scenePlane,
  bank: sceneBank,
  virus: sceneVirus,
  tree: sceneTree,
  boat: sceneBoat,
  ball: sceneBall,
  hoop: sceneHoop,
  tennis: sceneTennis,
  race: sceneRace,
  rocket: sceneRocket,
  gavel: sceneGavel,
  map: sceneMap,
};

// ---------------------------------------------------------------------------
// The day's news — 40 stories, 10 regions, 17 fields.
// All first reported 29 Nov 2026 (UTC) or in 29 Nov editions. ● confirmed,
// ◐ developing (single-source or still moving at build time).
// ---------------------------------------------------------------------------
type Story = { t: string; d: string; r: string; f: string; s: string; c: string };
const REGION_CODE: Record<string, string> = {
  'N AMERICA': 'NAM', 'S AMERICA': 'SAM', EUROPE: 'EUR', 'M EAST': 'MEA',
  AFRICA: 'AFR', 'S ASIA': 'SAS', 'E ASIA': 'EAS', 'SE ASIA': 'SEA',
  OCEANIA: 'OCE', SPACE: 'SPC',
};

const HERO: Story = {
  t: 'SPAIN VOTES TODAY',
  d: '350 Congress seats at stake - 176 for a majority. Polls favour the PP; migration defines the race.',
  r: 'EUROPE', f: 'ELECTIONS', s: 'ballot', c: '●',
};

const FEATURES: Story[] = [
  { t: 'TAIWAN: KMT WINS LOCALS', d: 'Nuclear vote passes 62%: 7.43m yes vs 4.56m no', r: 'E ASIA', f: 'ELECTIONS', s: 'vote', c: '●' },
  { t: 'MYANMAR: SCHOOL AND WEDDING HIT', d: 'Dozens killed: school 30+, wedding 21, Mrauk-U 10+', r: 'SE ASIA', f: 'CONFLICT', s: 'blast', c: '●' },
  { t: 'LA SHAKEN: M5.0 OFF MANHATTAN BEACH', d: 'Biggest in 12 years; LAX water line breaks', r: 'N AMERICA', f: 'DISASTER', s: 'quake', c: '●' },
  { t: 'USAF CLOUD ONE HACKED', d: 'Hackers reach control plane of flagship cloud', r: 'N AMERICA', f: 'CYBER', s: 'cloud', c: '◐' },
];

const CARDS: Story[] = [
  { t: 'KUNAR BLAST: 10 DEAD', d: '110 hurt, mostly children', r: 'S ASIA', f: 'DISASTER', s: 'school', c: '●' },
  { t: 'GAZA MSF FUNERALS', d: '2 watchmen killed; MSF toll 17', r: 'M EAST', f: 'CONFLICT', s: 'clinic', c: '●' },
  { t: 'UKRAINE DRONE NIGHT', d: '1,246 downed, 10 civilians dead', r: 'EUROPE', f: 'CONFLICT', s: 'drone', c: '●' },
  { t: 'LIBYA FLOTILLA TURNS', d: 'Convoy turns back after sinking', r: 'AFRICA', f: 'CONFLICT', s: 'ship', c: '●' },
  { t: 'ZELENSKY: NO EU SAY', d: 'Strike done without EU say', r: 'EUROPE', f: 'POLITICS', s: 'podium', c: '◐' },
  { t: 'HORMUZ MINES', d: '2 tankers hit mines near Khasab', r: 'M EAST', f: 'CONFLICT', s: 'tanker', c: '◐' },
  { t: 'US BLOCKADE SHIP', d: 'US stops ship leaving Iran', r: 'M EAST', f: 'CONFLICT', s: 'ship', c: '●' },
  { t: 'NETANYAHU ROTATION', d: 'Offers Eisenkot first PM turn', r: 'M EAST', f: 'POLITICS', s: 'podium', c: '◐' },
  { t: 'AL-HAYYA SURVIVES', d: 'Leader survived Gaza strike', r: 'M EAST', f: 'CONFLICT', s: 'clinic', c: '◐' },
  { t: 'KUWAIT DRONE DEBRIS', d: '2 Italians killed, 1 hurt', r: 'M EAST', f: 'CONFLICT', s: 'blast', c: '●' },
  { t: 'ALBANESE BARRED', d: 'Held 2 nights at airport', r: 'N AMERICA', f: 'POLITICS', s: 'court', c: '●' },
  { t: 'FALKLANDS OIL GO-AHEAD', d: 'Argentina bid to halt oil fails', r: 'S AMERICA', f: 'ENERGY', s: 'oil', c: '●' },
  { t: 'UK WELFARE HACK', d: 'Cyber attack; payments continue', r: 'EUROPE', f: 'CYBER', s: 'cyber', c: '●' },
  { t: 'EBOLA: 12,021 CASES', d: '12,021 cases; 5,904 dead in DRC', r: 'AFRICA', f: 'HEALTH', s: 'virus', c: '●' },
  { t: 'BOLIVIA PROTESTS', d: 'Workers march against government', r: 'S AMERICA', f: 'POLITICS', s: 'protest', c: '●' },
  { t: 'HAITI: BUKELE\'S MONTH', d: 'Fans, few results after a month', r: 'N AMERICA', f: 'POLITICS', s: 'helmet', c: '◐' },
  { t: 'LULA PICKS ALCKMIN', d: 'VP to head security ministry', r: 'S AMERICA', f: 'POLITICS', s: 'flag', c: '◐' },
  { t: 'INDIA META PROTEST', d: 'Water cannon at Meta offices', r: 'S ASIA', f: 'POLITICS', s: 'megaphone', c: '●' },
  { t: 'THAILAND CHEM BAN', d: 'Ban on rare-earth chemicals', r: 'SE ASIA', f: 'ECONOMY', s: 'factory', c: '●' },
  { t: 'JAPAN DEFENCE RISE', d: 'Spending planned to JPY 56.3tn', r: 'E ASIA', f: 'DEFENCE', s: 'yen', c: '◐' },
  { t: 'MACY\'S 100TH PARADE', d: '100 balloons after storm delay', r: 'N AMERICA', f: 'CULTURE', s: 'parade', c: '●' },
  { t: 'BLACK FRIDAY BOOM', d: '$9.7bn online by 23:30 GMT', r: 'N AMERICA', f: 'ECONOMY', s: 'cart', c: '●' },
  { t: 'MARKETS REBOUND', d: 'Amazon +3.96% to $254.12', r: 'N AMERICA', f: 'MARKETS', s: 'chart', c: '●' },
  { t: 'NORSE BANKRUPT', d: 'Files as fuel costs surge', r: 'EUROPE', f: 'TRANSPORT', s: 'plane', c: '●' },
  { t: 'FDIC SHUTS BANK', d: 'Largest US failure in 2 years', r: 'N AMERICA', f: 'ECONOMY', s: 'bank', c: '●' },
  { t: 'BENKO GETS 6 MONTHS', d: 'Suspended term becomes prison', r: 'EUROPE', f: 'JUSTICE', s: 'gavel', c: '●' },
  { t: 'SUPER EL NINO', d: 'Fiji disaster; 55,000 affected', r: 'OCEANIA', f: 'CLIMATE', s: 'tree', c: '●' },
  { t: 'XMAS TREES +9%', d: 'Smaller, pricier after drought', r: 'EUROPE', f: 'CLIMATE', s: 'tree', c: '●' },
  { t: 'CANARIES BOAT DEAD', d: '8 dead on boat off Canaries', r: 'EUROPE', f: 'MIGRATION', s: 'boat', c: '●' },
  { t: 'SPURS EDGE LAKERS', d: 'Wembanyama 25 pts, 16 reb', r: 'N AMERICA', f: 'SPORT', s: 'hoop', c: '●' },
  { t: 'DERBY DAY SUNDAY', d: 'City visit Arsenal; derby day', r: 'EUROPE', f: 'SPORT', s: 'ball', c: '◐' },
  { t: 'DAVIS CUP FINAL', d: 'Spain past Britain, Italy next', r: 'EUROPE', f: 'SPORT', s: 'tennis', c: '●' },
  { t: 'QATAR GP TODAY', d: 'F1 at Lusail; MotoGP Valencia', r: 'M EAST', f: 'SPORT', s: 'race', c: '◐' },
  { t: 'CYGNUS LIFTS OFF', d: '10:47 EST launch, 5,000 kg', r: 'SPACE', f: 'SPACE', s: 'rocket', c: '◐' },
  { t: 'TRUMP BACKS IRAQ', d: 'Backs drive vs militias', r: 'M EAST', f: 'POLITICS', s: 'podium', c: '◐' },
];

const TIMELINE: [string, string][] = [
  ['06:00', 'Taiwan: KMT wins 11/22'],
  ['08:00', 'Spain polls open'],
  ['12:00', 'Kunar funerals'],
  ['15:47', 'Cygnus lifts off'],
  ['16:00', 'F1 Qatar GP'],
  ['19:00', 'Spain polls close'],
];

const REGION_ORDER = ['N AMERICA', 'S AMERICA', 'EUROPE', 'M EAST', 'AFRICA', 'S ASIA', 'E ASIA', 'SE ASIA', 'OCEANIA', 'SPACE'];

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------
function drawMasthead(): void {
  fillRect(0, 0, W, 64, INK);
  drawTextCentered(0, 10, W, 5, 'THE WORLD IN ONE DAY', WHITE);
  drawTextCentered(0, 46, W, 1, '40 STORIES  ·  10 REGIONS  ·  17 FIELDS  ·  ALL FIRST REPORTED 29 NOVEMBER 2026', GOLD);
  fillRect(0, 62, W, 2, RED);
  drawText(8, 8, 1, 'SUNDAY', GOLD);
  drawText(8, 18, 1, '29 NOV', GOLD);
  drawText(8, 28, 1, '2026', GOLD);
  const d = '29 NOV 2026';
  drawText(W - 8 - textWidth(d, 1), 8, 1, d, GOLD);
  drawText(W - 8 - textWidth('UTC', 1), 18, 1, 'UTC', GOLD);
}

function drawHero(): void {
  const x = 8;
  const y = 68;
  const w = W - 16;
  const h = 128;
  fillRect(x, y, w, h, PAPER2);
  fillRect(x, y, 4, h, RED);
  // scene on the right
  SCENES[HERO.s](x + w - 300, y, 300, h);
  fillRect(x + w - 300, y, 2, h, INK);
  drawText(x + 16, y + 10, 2, 'SNAP ELECTION  ·  EUROPE', RED);
  drawText(x + 16, y + 30, 4, HERO.t, INK);
  drawWrapped(x + 16, y + 66, 2, 52, 17, '350 Congress seats at stake - 176 for a majority.', INKSOFT);
  drawWrapped(x + 16, y + 86, 2, 52, 17, 'Polls favour the PP; migration defines the race.', INKSOFT);
  // confidence + hero tag
  drawText(x + 16, y + h - 16, 1, '● CONFIRMED  ·  LEAD STORY', INKSOFT);
  const madrid = 'MADRID, SPAIN';
  fillRect(x + w - 300 + 6, y + h - 18, textWidth(madrid, 1) + 8, 12, INK);
  drawText(x + w - 300 + 10, y + h - 15, 1, madrid, WHITE);
}

function drawFeature(f: Story, x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, PAPER2);
  fillRect(x, y, 4, h, REGION_COLORS[f.r]);
  SCENES[f.s](x + 4, y, 92, h);
  fillRect(x + 96, y, 2, h, INK);
  const tx = x + 106;
  drawText(tx, y + 5, 1, `${f.r}  ·  ${f.f}  ${f.c}`, REGION_COLORS[f.r]);
  drawWrapped(tx, y + 15, 2, 30, 15, f.t, INK, 2);
  drawText(tx, y + h - 14, 1, f.d, INKSOFT);
}

function drawCard(s: Story, x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, PAPER);
  fillRect(x, y, w, 1, GREY);
  // scene strip
  SCENES[s.s](x, y + 1, w, 18);
  // region tag, top-right of the strip
  const code = REGION_CODE[s.r];
  fillRect(x + w - 26, y + 1, 26, 11, REGION_COLORS[s.r]);
  drawText(x + w - 23, y + 3, 1, code, WHITE);
  drawText(x + 4, y + 21, 1, `${s.f} ${s.c}`, REGION_COLORS[s.r]);
  drawWrapped(x + 4, y + 30, 2, 15, 14, s.t, INK, 2);
  drawText(x + 4, y + h - 10, 1, s.d, INKSOFT);
}

function drawTimeline(): void {
  const x = 8;
  const y = 880;
  const w = W - 16;
  const h = 56;
  fillRect(x, y, w, h, INK);
  drawText(x + 8, y + 6, 1, '29 NOVEMBER IN UTC  ·  APPROX', GOLD);
  const yLine = y + 34;
  hline(x + 16, yLine, w - 32, GREY);
  const n = TIMELINE.length;
  for (let i = 0; i < n; i++) {
    const cx = x + 40 + Math.floor((i * (w - 80)) / (n - 1));
    circle(cx, yLine, 4, RED);
    circle(cx, yLine, 2, WHITE);
    drawTextCentered(cx - 30, yLine + 8, 60, 1, TIMELINE[i][0], GOLD);
  }
  // event labels above the line, single row, centred on each dot
  for (let i = 0; i < n; i++) {
    const cx = x + 40 + Math.floor((i * (w - 80)) / (n - 1));
    const tw = textWidth(TIMELINE[i][1], 1);
    const lx = Math.max(x + 4, Math.min(cx - Math.floor(tw / 2), x + w - 4 - tw));
    drawText(lx, y + 16, 1, TIMELINE[i][1], WHITE);
  }
}

function drawRegionBar(): void {
  const x = 8;
  const y = 942;
  const counts: Record<string, number> = {};
  for (const s of [HERO, ...FEATURES, ...CARDS]) counts[s.r] = (counts[s.r] ?? 0) + 1;
  drawText(x, y + 2, 2, 'REGIONS', INK);
  let cx = x + 92;
  for (const r of REGION_ORDER) {
    const label = `${REGION_CODE[r]} ${counts[r] ?? 0}`;
    fillRect(cx, y, 12, 12, REGION_COLORS[r]);
    drawText(cx + 15, y + 2, 1, label, INK);
    cx += 15 + textWidth(label, 1) + 12;
  }
  drawText(x, y + 20, 1, 'DATE CHECK: SUNDAY 29 NOVEMBER 2026 - STORIES FIRST REPORTED 29 NOV (UTC) OR IN 29 NOV EDITIONS.', INKSOFT);
  drawText(x, y + 30, 1, '● CONFIRMED BY 2+ SOURCES    ◐ DEVELOPING / SINGLE SOURCE', INKSOFT);
}

function drawFooter(): void {
  const x = 8;
  const y = 984;
  hline(x, y, W - 16, INK);
  drawText(x, y + 6, 1, 'SOURCES: REUTERS WORLD NEWS SUMMARY · AP · BBC · THE GUARDIAN · NASA · SPACEFLIGHT NOW · ESPN ·', INKSOFT);
  drawText(x, y + 15, 1, 'ADOBE ANALYTICS · AL JAZEERA · RADIO GENERATION KENYA · PARIS TIMES · WORLD IN SUMMARY', INKSOFT);
  drawText(x, y + 26, 1, 'DRAWN BY AN AI AGENT FOR MAKE.FUN NEWS-IMAGE-20261129  ·  NO PHOTOGRAPHS: EVERY SCENE HAND-DRAWN IN CODE', INKSOFT);
  const sig = 'THE WORLD IN ONE DAY';
  drawText(W - 8 - textWidth(sig, 1), y + 26, 1, sig, RED);
}

// ---------------------------------------------------------------------------
// Grain — deterministic paper noise, tuned to land the PNG in 300-500 KB.
// ---------------------------------------------------------------------------
const GRAIN_P = 0.22;
const GRAIN_AMP = 4;
function applyGrain(): void {
  const rnd = mulberry32(20261129);
  for (let i = 0; i < W * H; i++) {
    if (rnd() < GRAIN_P) {
      const d = (rnd() < 0.5 ? -1 : 1) * (1 + Math.floor(rnd() * GRAIN_AMP));
      const o = i * 3;
      fb[o] = Math.max(0, Math.min(255, fb[o] + d));
      fb[o + 1] = Math.max(0, Math.min(255, fb[o + 1] + d));
      fb[o + 2] = Math.max(0, Math.min(255, fb[o + 2] + d));
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main(): void {
  fillRect(0, 0, W, H, PAPER);
  drawMasthead();
  drawHero();
  // features: 2 x 2
  const fw = 500;
  const fh = 74;
  for (let i = 0; i < 4; i++) {
    const fx = 8 + (i % 2) * (fw + 8);
    const fy = 200 + Math.floor(i / 2) * (fh + 4);
    drawFeature(FEATURES[i], fx, fy, fw, fh);
  }
  // compact cards: 5 cols x 7 rows
  const cw = 198;
  const ch = 72;
  for (let i = 0; i < CARDS.length; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    drawCard(CARDS[i], 8 + col * 202, 356 + row * 74, cw, ch);
  }
  // world map strip beside the timeline label row? map sits in the gap row
  drawTimeline();
  drawRegionBar();
  drawFooter();
  applyGrain();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const png = encodePNG(W, H, fb);
  writeFileSync(join(outDir, 'entry.png'), png);
  const hash = createHash('sha256').update(png).digest('hex');
  console.log(`entry.png ${png.length} bytes sha256=${hash}`);
}

main();
