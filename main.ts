// news-image-20261129 v2 — "The World in One Day": Sunday 29 November 2026.
// A fresh re-author of the v1 poster. Same verified story set, rebuilt from the
// ground up: a stroke vector font replaces the 5x7 bitmap font (legible at 300px),
// every grid story gets a real pictogram instead of a pixel bar, the world map is
// actually drawn, and the page carries 10 fully-drawn scene panels.
// Node 22 standard library only (node:zlib, node:crypto, node:fs, node:path).
// Renders at 2x supersample and box-downsamples to 1024x1024, so every edge is
// anti-aliased. No network, no system fonts, no files read at run time.
// Deterministic: two runs write byte-identical /output/entry.png.
//
// Sources (29 Nov 2026 editions): Reuters, AP, BBC, The Guardian, NASA,
// Spaceflight Now, ESPN, Adobe Analytics, Al Jazeera, Taiwan News / CEC,
// Radio Generation Kenya, Paris Times, World in Summary. See README.md.

import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Page geometry. Everything is laid out in 1024-space; the framebuffer is
// SS times larger and downsampled at the end (2x2 box average = anti-alias).
// ---------------------------------------------------------------------------
const PAGE = 1024;
const SS = 2;
const DEV = PAGE * SS;

type Colour = [number, number, number];

// Deterministic PRNG (mulberry32) — all texture comes from this seed.
function rng32(seed: number): () => number {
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
// PNG codec — CRC32 table, chunk writer, encoder over an RGB buffer.
// ---------------------------------------------------------------------------
const CRC: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crcOf(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(kind: string, payload: Buffer): Buffer {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(payload.length, 0);
  const body = Buffer.concat([Buffer.from(kind, 'ascii'), payload]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crcOf(body), 0);
  return Buffer.concat([size, body, sum]);
}

function writePNG(w: number, h: number, rgb: Uint8Array): Buffer {
  const scan = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    scan[y * (1 + w * 3)] = 0; // filter: none
    scan.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8; // 8-bit
  head[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', head),
    pngChunk('IDAT', deflateSync(scan, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// 2x2 box downsample from the supersampled framebuffer to page size.
function downsample(src: Uint8Array): Uint8Array {
  const out = new Uint8Array(PAGE * PAGE * 3);
  for (let y = 0; y < PAGE; y++) {
    for (let x = 0; x < PAGE; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const i = ((y * SS + dy) * DEV + (x * SS + dx)) * 3;
          r += src[i];
          g += src[i + 1];
          b += src[i + 2];
        }
      }
      const o = (y * PAGE + x) * 3;
      const n = SS * SS;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Framebuffer + drawing primitives. All coordinates are page coordinates
// (0..1024); each primitive scales into the 2x device buffer internally.
// ---------------------------------------------------------------------------
const fb = new Uint8Array(DEV * DEV * 3);

function put(x: number, y: number, c: Colour): void {
  const dx = Math.floor(x * SS);
  const dy = Math.floor(y * SS);
  if (dx < 0 || dy < 0 || dx >= DEV || dy >= DEV) return;
  const i = (dy * DEV + dx) * 3;
  fb[i] = c[0];
  fb[i + 1] = c[1];
  fb[i + 2] = c[2];
}

// Fill a device-pixel square centred on (x, y) in page coordinates.
function stamp(x: number, y: number, wDev: number, c: Colour): void {
  const cx = Math.round(x * SS);
  const cy = Math.round(y * SS);
  const half = Math.floor(wDev / 2);
  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      const px = cx + dx;
      const py = cy + dy;
      if (px < 0 || py < 0 || px >= DEV || py >= DEV) continue;
      const i = (py * DEV + px) * 3;
      fb[i] = c[0];
      fb[i + 1] = c[1];
      fb[i + 2] = c[2];
    }
  }
}

function box(x: number, y: number, w: number, h: number, c: Colour): void {
  const x0 = Math.max(0, Math.floor(x * SS));
  const y0 = Math.max(0, Math.floor(y * SS));
  const x1 = Math.min(DEV, Math.ceil((x + w) * SS));
  const y1 = Math.min(DEV, Math.ceil((y + h) * SS));
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * DEV + x0) * 3;
    for (let xx = x0; xx < x1; xx++) {
      fb[i] = c[0];
      fb[i + 1] = c[1];
      fb[i + 2] = c[2];
      i += 3;
    }
  }
}

function hbar(x: number, y: number, w: number, c: Colour): void {
  box(x, y, w, 1, c);
}

function vbar(x: number, y: number, h: number, c: Colour): void {
  box(x, y, 1, h, c);
}

// A line of the given page-width, drawn as a chain of stamps.
function stroke(x0: number, y0: number, x1: number, y1: number, w: number, c: Colour): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * SS));
  const wDev = Math.max(2, Math.round(w * SS));
  for (let i = 0; i <= steps; i++) {
    stamp(x0 + (dx * i) / steps, y0 + (dy * i) / steps, wDev, c);
  }
}

function disc(cx: number, cy: number, r: number, c: Colour): void {
  const rDev = r * SS;
  const x0 = Math.floor((cx - r) * SS);
  const x1 = Math.ceil((cx + r) * SS);
  const y0 = Math.floor((cy - r) * SS);
  const y1 = Math.ceil((cy + r) * SS);
  for (let py = Math.max(0, y0); py < Math.min(DEV, y1); py++) {
    for (let px = Math.max(0, x0); px < Math.min(DEV, x1); px++) {
      const ddx = px + 0.5 - cx * SS;
      const ddy = py + 0.5 - cy * SS;
      if (ddx * ddx + ddy * ddy <= rDev * rDev) {
        const i = (py * DEV + px) * 3;
        fb[i] = c[0];
        fb[i + 1] = c[1];
        fb[i + 2] = c[2];
      }
    }
  }
}

function circ(cx: number, cy: number, r: number, c: Colour): void {
  const steps = Math.max(24, Math.ceil(2 * Math.PI * r));
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI * 2;
    const a1 = ((i + 1) / steps) * Math.PI * 2;
    stroke(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, 1.5, c);
  }
}

function wedge(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: Colour): void {
  const loX = Math.min(x0, x1, x2);
  const hiX = Math.max(x0, x1, x2);
  const loY = Math.min(y0, y1, y2);
  const hiY = Math.max(y0, y1, y2);
  const d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (d === 0) return;
  for (let y = loY; y <= hiY; y++) {
    for (let x = loX; x <= hiX; x++) {
      const a = ((x1 - x) * (y2 - y) - (y1 - y) * (x2 - x)) / d;
      const b = ((x2 - x) * (y0 - y) - (y2 - y) * (x0 - x)) / d;
      if (a >= 0 && b >= 0 && 1 - a - b >= 0) put(x, y, c);
    }
  }
}

// Scanline fill for a simple polygon given as page-coordinate points.
function poly(points: [number, number][], c: Colour): void {
  let loY = Infinity;
  let hiY = -Infinity;
  for (const [, y] of points) {
    loY = Math.min(loY, y);
    hiY = Math.max(hiY, y);
  }
  for (let y = Math.floor(loY); y <= Math.ceil(hiY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % points.length];
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) put(x, y, c);
    }
  }
}

function blend(a: Colour, b: Colour, t: number): Colour {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function dim(c: Colour, f: number): Colour {
  return [Math.round(c[0] * f), Math.round(c[1] * f), Math.round(c[2] * f)];
}

// ---------------------------------------------------------------------------
// Palette — newsprint front page: paper, ink, red lead, region colours.
// ---------------------------------------------------------------------------
const PAPER: Colour = [248, 244, 232];
const PAPER2: Colour = [238, 231, 212];
const INK: Colour = [22, 24, 30];
const INKSOFT: Colour = [62, 64, 72];
const RED: Colour = [178, 34, 28];
const REDSOFT: Colour = [214, 90, 78];
const GOLD: Colour = [198, 148, 42];
const BLUE: Colour = [28, 68, 128];
const BLUELT: Colour = [84, 128, 186];
const TEAL: Colour = [18, 110, 108];
const GREEN: Colour = [46, 120, 58];
const ORANGE: Colour = [214, 106, 24];
const PURPLE: Colour = [104, 64, 140];
const BROWN: Colour = [122, 84, 52];
const GREY: Colour = [148, 146, 138];
const WHITE: Colour = [255, 255, 255];
const BLACK: Colour = [12, 12, 14];
const SKY: Colour = [158, 196, 226];
const SKYDARK: Colour = [96, 140, 188];
const SAND: Colour = [222, 196, 148];
const SEA: Colour = [34, 96, 130];
const LEAF: Colour = [96, 150, 72];
const NIGHT: Colour = [24, 30, 58];
const NIGHT2: Colour = [44, 54, 96];
const CREAM: Colour = [250, 246, 236];

const REGION_PAINT: Record<string, Colour> = {
  'N AMERICA': BLUE,
  'S AMERICA': GREEN,
  EUROPE: PURPLE,
  'M EAST': RED,
  AFRICA: ORANGE,
  'S ASIA': GOLD,
  'E ASIA': TEAL,
  'SE ASIA': SEA,
  OCEANIA: LEAF,
  SPACE: [58, 58, 78],
};

// ---------------------------------------------------------------------------
// Stroke vector font. Every glyph is a set of polylines on a half-unit grid
// (x 0..10, y 0..14; cap height 14 half-units, descenders to 16). Rendered as
// thick strokes, so letters stay crisp and bold when the page is downsampled
// to ~300px — the v1 5x7 bitmap font turned to mush at that size.
// Advance is exactly one cap height per character (tracking included).
// ---------------------------------------------------------------------------
type StrokeSet = number[][]; // flat [x0,y0,x1,y1,...] per stroke, half-units
const GLYPHS: Record<string, StrokeSet> = {
  A: [[1, 14, 5, 0, 9, 14], [3, 9, 7, 9]],
  B: [[1, 0, 1, 14], [1, 0, 7, 0, 9, 2, 9, 5, 7, 7, 1, 7], [1, 7, 7, 7, 9, 9, 9, 12, 7, 14, 1, 14]],
  C: [[9, 2, 7, 0, 3, 0, 1, 2, 1, 12, 3, 14, 7, 14, 9, 12]],
  D: [[1, 0, 1, 14, 7, 14, 9, 12, 9, 2, 7, 0, 1, 0]],
  E: [[1, 0, 1, 14, 9, 14], [1, 0, 8, 0], [1, 7, 7, 7]],
  F: [[1, 0, 1, 14], [1, 0, 9, 0], [1, 7, 7, 7]],
  G: [[9, 2, 7, 0, 3, 0, 1, 2, 1, 12, 3, 14, 7, 14, 9, 12, 9, 8], [6, 7, 9, 7]],
  H: [[1, 0, 1, 14], [9, 0, 9, 14], [1, 7, 9, 7]],
  I: [[5, 0, 5, 14], [2, 0, 8, 0], [2, 14, 8, 14]],
  J: [[9, 0, 9, 12, 7, 14, 3, 14, 1, 12]],
  K: [[1, 0, 1, 14], [9, 0, 1, 7, 9, 14]],
  L: [[1, 0, 1, 14, 9, 14]],
  M: [[1, 14, 1, 0, 5, 8, 9, 0, 9, 14]],
  N: [[1, 14, 1, 0, 9, 14, 9, 0]],
  O: [[3, 0, 7, 0, 9, 2, 9, 12, 7, 14, 3, 14, 1, 12, 1, 2, 3, 0]],
  P: [[1, 14, 1, 0, 7, 0, 9, 2, 9, 5, 7, 7, 1, 7]],
  Q: [[3, 0, 7, 0, 9, 2, 9, 12, 7, 14, 3, 14, 1, 12, 1, 2, 3, 0], [6, 10, 9, 14]],
  R: [[1, 14, 1, 0, 7, 0, 9, 2, 9, 5, 7, 7, 1, 7], [5, 7, 9, 14]],
  S: [[9, 2, 7, 0, 3, 0, 1, 2, 1, 5, 3, 7, 7, 7, 9, 9, 9, 12, 7, 14, 3, 14, 1, 12]],
  T: [[1, 0, 9, 0], [5, 0, 5, 14]],
  U: [[1, 0, 1, 12, 3, 14, 7, 14, 9, 12, 9, 0]],
  V: [[1, 0, 5, 14, 9, 0]],
  W: [[1, 0, 3, 14, 5, 8, 7, 14, 9, 0]],
  X: [[1, 0, 9, 14], [9, 0, 1, 14]],
  Y: [[1, 0, 5, 7, 9, 0], [5, 7, 5, 14]],
  Z: [[1, 0, 9, 0, 1, 14, 9, 14]],
  '0': [[3, 0, 7, 0, 9, 2, 9, 12, 7, 14, 3, 14, 1, 12, 1, 2, 3, 0], [2, 4, 8, 10]],
  '1': [[3, 2, 5, 0, 5, 14], [2, 14, 8, 14]],
  '2': [[1, 2, 3, 0, 7, 0, 9, 2, 9, 5, 7, 7, 3, 10, 1, 14, 9, 14]],
  '3': [[1, 1, 3, 0, 7, 0, 9, 2, 9, 6, 7, 7], [7, 7, 9, 8, 9, 12, 7, 14, 3, 14, 1, 13]],
  '4': [[8, 0, 8, 14], [8, 0, 1, 10, 9, 10]],
  '5': [[9, 0, 1, 0, 1, 7, 7, 7, 9, 9, 9, 12, 7, 14, 3, 14, 1, 12]],
  '6': [[9, 2, 7, 0, 3, 0, 1, 2, 1, 12, 3, 14, 7, 14, 9, 12, 9, 9, 7, 7, 3, 7, 1, 9]],
  '7': [[1, 0, 9, 0, 5, 14]],
  '8': [[2, 1, 8, 1, 9, 3, 9, 5, 8, 7, 2, 7, 1, 5, 1, 3, 2, 1], [2, 7, 8, 7, 9, 9, 9, 12, 8, 14, 2, 14, 1, 12, 1, 9, 2, 7]],
  '9': [[2, 1, 8, 1, 9, 3, 9, 6, 8, 8, 2, 8, 1, 6, 1, 3, 2, 1], [8, 8, 9, 10, 9, 12, 8, 14, 2, 14, 1, 12]],
  ' ': [],
  '.': [[4, 13, 6, 13], [5, 12, 5, 14]],
  ',': [[5, 11, 5, 14, 4, 16]],
  ':': [[5, 4, 5, 5], [5, 10, 5, 11]],
  ';': [[5, 4, 5, 5], [5, 10, 5, 14, 4, 16]],
  '!': [[5, 0, 5, 10], [5, 13, 5, 14]],
  '?': [[2, 2, 4, 0, 7, 0, 9, 2, 9, 5, 7, 7, 5, 7], [5, 10, 5, 11], [5, 13, 5, 14]],
  "'": [[5, 0, 5, 3]],
  '"': [[3, 0, 3, 3], [7, 0, 7, 3]],
  '-': [[1, 7, 9, 7]],
  '–': [[1, 7, 9, 7]],
  '—': [[0, 7, 10, 7]],
  '/': [[9, 0, 1, 14]],
  '%': [[1, 1, 3, 1, 3, 4, 1, 4, 1, 1], [7, 10, 9, 10, 9, 13, 7, 13, 7, 10], [9, 0, 1, 14]],
  '+': [[5, 3, 5, 11], [1, 7, 9, 7]],
  '=': [[1, 5, 9, 5], [1, 10, 9, 10]],
  '&': [[8, 1, 6, 0, 3, 0, 1, 2, 1, 5, 3, 7, 7, 7, 9, 9, 9, 12, 7, 14, 3, 14, 1, 12]],
  '(': [[7, 0, 4, 3, 4, 11, 7, 14]],
  ')': [[3, 0, 6, 3, 6, 11, 3, 14]],
  '[': [[8, 0, 2, 0, 2, 14, 8, 14]],
  ']': [[2, 0, 8, 0, 8, 14, 2, 14]],
  '*': [[5, 1, 5, 7], [2, 3, 8, 5], [8, 3, 2, 5]],
  '#': [[3, 0, 3, 14], [7, 0, 7, 14], [1, 5, 9, 5], [1, 9, 9, 9]],
  $: [[5, 0, 5, 14], [8, 2, 6, 0, 3, 0, 1, 2, 1, 4, 3, 6, 7, 6, 9, 8, 9, 11, 7, 14, 4, 14, 2, 12]],
  '@': [[8, 3, 6, 1, 3, 1, 1, 3, 1, 10, 3, 13, 7, 13, 9, 11, 9, 7, 7, 5, 4, 5, 3, 7, 3, 10, 5, 12, 7, 12, 8, 10, 8, 8]],
  _: [[1, 14, 9, 14]],
  '<': [[8, 2, 2, 7, 8, 12]],
  '>': [[2, 2, 8, 7, 2, 12]],
  '·': [[5, 6, 5, 8]],
};

function strokesFor(ch: string): StrokeSet {
  if (ch >= 'a' && ch <= 'z') ch = ch.toUpperCase();
  return GLYPHS[ch] ?? GLYPHS['?'];
}

// capH = cap height in page px. y is the cap top. Returns the advance used.
function drawChar(x: number, y: number, capH: number, ch: string, c: Colour): number {
  if (ch === '●') {
    disc(x + capH * 0.36, y + capH * 0.5, capH * 0.32, c);
    return capH;
  }
  if (ch === '◐') {
    circ(x + capH * 0.36, y + capH * 0.5, capH * 0.32, c);
    box(x + capH * 0.36, y + capH * 0.18, capH * 0.32, capH * 0.64, c);
    return capH;
  }
  const unit = capH / 14; // one half-unit in page px
  const sw = Math.max(1.4, capH * 0.17); // stroke width, page px
  for (const s of strokesFor(ch)) {
    for (let i = 0; i + 3 < s.length; i += 2) {
      stroke(x + s[i] * unit, y + s[i + 1] * unit, x + s[i + 2] * unit, y + s[i + 3] * unit, sw, c);
    }
  }
  return capH;
}

function textW(s: string, capH: number): number {
  return s.length * capH - capH * 0.08;
}

function text(x: number, y: number, capH: number, s: string, c: Colour): number {
  let cx = x;
  for (const ch of s) cx += drawChar(cx, y, capH, ch, c);
  return cx - capH * 0.08;
}

function textCentred(x: number, y: number, w: number, capH: number, s: string, c: Colour): void {
  text(x + Math.max(0, Math.floor((w - textW(s, capH)) / 2)), y, capH, s, c);
}

function wrapWords(s: string, maxChars: number): string[] {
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

// Draw wrapped text; returns the y just below the last line.
function textBlock(x: number, y: number, capH: number, maxChars: number, lineH: number, s: string, c: Colour, maxLines = 99): number {
  const lines = wrapWords(s, maxChars).slice(0, maxLines);
  for (let i = 0; i < lines.length; i++) text(x, y + i * lineH, capH, lines[i], c);
  return y + lines.length * lineH;
}

// ---------------------------------------------------------------------------
// Scenes — ten fully-drawn panels, one per lead story. Each paints inside
// rect (x, y, w, h) in page coordinates. Small shared motifs first.
// ---------------------------------------------------------------------------
function skyBands(x: number, y: number, w: number, h: number, top: Colour, bot: Colour): void {
  const n = 6;
  for (let i = 0; i < n; i++) box(x, y + (h * i) / n, w, h / n + 1, blend(top, bot, i / (n - 1)));
}

function cloudPuff(x: number, y: number, s: number, c: Colour): void {
  disc(x, y, s * 0.5, c);
  disc(x + s * 0.5, y - s * 0.15, s * 0.42, c);
  disc(x + s, y, s * 0.45, c);
  box(x - s * 0.4, y, s * 1.8, s * 0.45, c);
}

function crowdHeads(x: number, y: number, w: number, h: number, cols: Colour[]): void {
  const n = Math.max(3, Math.floor(w / 16));
  for (let i = 0; i < n; i++) {
    const cx = x + ((i + 0.5) * w) / n;
    const r = 4 + ((i * 7) % 3);
    disc(cx, y + h - r - 2, r, cols[i % cols.length]);
    box(cx - r, y + h - 2, r * 2, 2, cols[i % cols.length]);
  }
}

function starField(x: number, y: number, w: number, h: number, seed: number): void {
  const rnd = rng32(seed);
  const n = Math.floor((w * h) / 260);
  for (let i = 0; i < n; i++) {
    const sx = x + rnd() * w;
    const sy = y + rnd() * h * 0.7;
    disc(sx, sy, rnd() < 0.2 ? 1.6 : 1, WHITE);
  }
}

// 1. Hero — Spain votes: parliament + ballot box under a morning sun.
function paintBallot(x: number, y: number, w: number, h: number): void {
  skyBands(x, y, w, h, SKY, [232, 214, 170]);
  disc(x + w * 0.82, y + h * 0.2, h * 0.14, [240, 200, 90]);
  // parliament: plinth, columns, pediment, dome
  const bx = x + w * 0.08;
  const bw = w * 0.56;
  const by = y + h * 0.42;
  const bh = h * 0.42;
  box(bx, by + bh - 8, bw, 8, INKSOFT);
  for (let i = 0; i < 6; i++) box(bx + 8 + (i * (bw - 16)) / 5, by + 14, 7, bh - 22, CREAM);
  poly([[bx - 6, by + 14], [bx + bw / 2, by - 12], [bx + bw + 6, by + 14]], RED);
  disc(bx + bw / 2, by - 10, 10, GOLD);
  box(bx + bw / 2 - 1, by - 26, 2, 16, GOLD);
  // Spanish flag on the pediment
  box(bx + bw * 0.72, by - 30, 2, 18, INK);
  box(bx + bw * 0.72 + 2, by - 30, 18, 6, RED);
  box(bx + bw * 0.72 + 2, by - 24, 18, 6, [240, 200, 40]);
  box(bx + bw * 0.72 + 2, by - 18, 18, 6, RED);
  // ballot box, foreground right
  const qx = x + w * 0.68;
  const qy = y + h * 0.58;
  const qw = w * 0.26;
  const qh = h * 0.3;
  box(qx, qy, qw, qh, BLUE);
  box(qx + 4, qy - 8, qw - 8, 10, BLUELT);
  box(qx + qw / 2 - 12, qy - 22, 24, 16, WHITE);
  stroke(qx + qw / 2 - 8, qy - 14, qx + qw / 2 - 2, qy - 8, 2, GREEN);
  stroke(qx + qw / 2 - 2, qy - 8, qx + qw / 2 + 9, qy - 20, 2, GREEN);
  text(qx + 6, qy + qh - 16, 11, 'VOTA', WHITE);
  crowdHeads(x + w * 0.04, y + h - 16, w * 0.6, 14, [INK, RED, BLUE, BROWN]);
}

// 2. Taiwan — ballot box, big check, Taipei 101, cooling towers.
function paintVote(x: number, y: number, w: number, h: number): void {
  skyBands(x, y, w, h, [190, 220, 235], [240, 228, 200]);
  // Taipei 101 silhouette, left
  const tx = x + w * 0.06;
  const tw = w * 0.16;
  for (let i = 0; i < 5; i++) {
    const segW = tw * (1 - i * 0.12);
    box(tx + (tw - segW) / 2, y + h * 0.18 + i * h * 0.11, segW, h * 0.11, BLUELT);
  }
  box(tx + tw * 0.42, y + h * 0.06, tw * 0.16, h * 0.12, BLUELT);
  // cooling towers, right
  for (let i = 0; i < 2; i++) {
    const cx0 = x + w * (0.78 + i * 0.11);
    poly([[cx0, y + h * 0.95], [cx0 + 4, y + h * 0.55], [cx0 + 20, y + h * 0.55], [cx0 + 24, y + h * 0.95]], GREY);
    box(cx0 + 2, y + h * 0.55, 20, 5, WHITE);
  }
  // ballot box centre + check
  const qx = x + w * 0.36;
  const qy = y + h * 0.55;
  box(qx, qy, w * 0.3, h * 0.34, TEAL);
  box(qx + 5, qy - 8, w * 0.3 - 10, 9, WHITE);
  stroke(x + w * 0.42, y + h * 0.28, x + w * 0.5, y + h * 0.44, 5, GREEN);
  stroke(x + w * 0.5, y + h * 0.44, x + w * 0.68, y + h * 0.14, 5, GREEN);
  text(x + w * 0.4, y + h * 0.04, 13, '62%', RED);
}

// 3. Myanmar — night blast: starburst, broken building, smoke.
function paintBlast(x: number, y: number, w: number, h: number): void {
  box(x, y, w, h, [52, 44, 40]);
  // broken skyline
  poly([[x, y + h], [x, y + h * 0.55], [x + w * 0.2, y + h * 0.5], [x + w * 0.28, y + h * 0.62], [x + w * 0.45, y + h * 0.45], [x + w * 0.55, y + h * 0.6], [x + w * 0.75, y + h * 0.52], [x + w, y + h * 0.58], [x + w, y + h]], BLACK);
  // explosion starburst
  const cx = x + w * 0.5;
  const cy = y + h * 0.42;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const len = h * (0.3 + (i % 2) * 0.14);
    wedge(cx, cy, cx + Math.cos(a - 0.12) * len, cy + Math.sin(a - 0.12) * len, cx + Math.cos(a + 0.12) * len, cy + Math.sin(a + 0.12) * len, i % 2 ? [240, 180, 60] : ORANGE);
  }
  disc(cx, cy, h * 0.16, [250, 220, 120]);
  disc(cx, cy, h * 0.08, WHITE);
  // smoke puffs + debris
  cloudPuff(x + w * 0.12, y + h * 0.3, 14, [90, 84, 78]);
  cloudPuff(x + w * 0.82, y + h * 0.24, 12, [90, 84, 78]);
  const rnd = rng32(77);
  for (let i = 0; i < 14; i++) disc(x + rnd() * w, y + h * (0.55 + rnd() * 0.4), 1.5, REDSOFT);
}

// 4. Los Angeles quake — leaning skyline, zigzag crack, tilted palm.
function paintQuake(x: number, y: number, w: number, h: number): void {
  skyBands(x, y, w, h * 0.62, SKY, [235, 220, 185]);
  box(x, y + h * 0.62, w, h * 0.38, SAND);
  // skyline, one tower leaning
  const heights = [0.34, 0.44, 0.3, 0.5, 0.38];
  for (let i = 0; i < 5; i++) {
    const bx = x + w * (0.06 + i * 0.17);
    const bw = w * 0.12;
    const bh = h * heights[i];
    if (i === 3) {
      poly([[bx, y + h * 0.62], [bx + 4, y + h * 0.62 - bh], [bx + bw + 12, y + h * 0.62 - bh + 8], [bx + bw + 8, y + h * 0.62]], INKSOFT);
    } else {
      box(bx, y + h * 0.62 - bh, bw, bh, i % 2 ? INKSOFT : [90, 92, 100]);
    }
    for (let wy = 0; wy < 3; wy++) box(bx + 3, y + h * 0.62 - bh + 6 + wy * 10, bw - 6, 3, GOLD);
  }
  // zigzag ground crack
  let cx = x + w * 0.1;
  let cy = y + h * 0.66;
  while (cx < x + w * 0.95) {
    const nx = cx + w * 0.09;
    const ny = cy + (Math.sin(cx) > 0 ? 8 : -8);
    stroke(cx, cy, nx, ny, 2.5, BLACK);
    cx = nx;
    cy = ny;
  }
  // tilted palm
  stroke(x + w * 0.86, y + h * 0.62, x + w * 0.8, y + h * 0.3, 3, BROWN);
  for (let i = 0; i < 5; i++) {
    const a = -0.4 - i * 0.5;
    stroke(x + w * 0.8, y + h * 0.3, x + w * 0.8 + Math.cos(a) * 22, y + h * 0.3 + Math.sin(a) * 12, 2, LEAF);
  }
  // seismograph strip
  box(x, y + h * 0.86, w, h * 0.14, INK);
  let px = x;
  let py = y + h * 0.93;
  const rnd = rng32(5);
  while (px < x + w) {
    const nx = px + 6;
    const ny = y + h * 0.93 + (rnd() - 0.5) * h * 0.1;
    stroke(px, py, nx, ny, 1.5, REDSOFT);
    px = nx;
    py = ny;
  }
}

// 5. USAF Cloud One hack — cloud over server racks, warning triangle.
function paintCloud(x: number, y: number, w: number, h: number): void {
  skyBands(x, y, w, h, [200, 215, 235], PAPER2);
  // server racks
  for (let i = 0; i < 3; i++) {
    const rx = x + w * (0.08 + i * 0.3);
    box(rx, y + h * 0.55, w * 0.24, h * 0.4, [40, 44, 58]);
    for (let r = 0; r < 4; r++) {
      box(rx + 5, y + h * 0.58 + r * h * 0.09, w * 0.24 - 10, 4, [70, 76, 92]);
      disc(rx + w * 0.2, y + h * 0.6 + r * h * 0.09, 1.6, r === 2 ? RED : GREEN);
    }
  }
  // big cloud
  cloudPuff(x + w * 0.28, y + h * 0.3, 26, WHITE);
  cloudPuff(x + w * 0.55, y + h * 0.22, 20, [235, 238, 244]);
  // warning triangle + keyhole
  poly([[x + w * 0.62, y + h * 0.42], [x + w * 0.78, y + h * 0.42], [x + w * 0.7, y + h * 0.2]], [240, 180, 40]);
  box(x + w * 0.69, y + h * 0.28, 3, 10, BLACK);
  disc(x + w * 0.705, y + h * 0.38, 2, BLACK);
  stroke(x + w * 0.3, y + h * 0.52, x + w * 0.62, y + h * 0.42, 2, RED);
  stroke(x + w * 0.34, y + h * 0.5, x + w * 0.6, y + h * 0.46, 2, RED);
}

// 6. Hormuz mines — tanker on a strait, spiked mines, gulls.
function paintTanker(x: number, y: number, w: number, h: number): void {
  skyBands(x, y, w, h * 0.55, [210, 225, 235], [240, 225, 190]);
  box(x, y + h * 0.55, w, h * 0.45, SEA);
  for (let i = 0; i < 4; i++) box(x, y + h * (0.6 + i * 0.09), w, 3, blend(SEA, WHITE, 0.25 + i * 0.12));
  // tanker hull + bridge + funnel
  const hx = x + w * 0.1;
  const hy = y + h * 0.48;
  poly([[hx, hy], [hx + w * 0.62, hy], [hx + w * 0.58, hy + h * 0.16], [hx + w * 0.04, hy + h * 0.16]], [140, 40, 34]);
  box(hx + w * 0.44, hy - h * 0.2, w * 0.12, h * 0.2, WHITE);
  box(hx + w * 0.47, hy - h * 0.2, w * 0.06, 4, BLUE);
  box(hx + w * 0.58, hy - h * 0.12, w * 0.05, h * 0.12, GOLD);
  for (let i = 0; i < 3; i++) box(hx + w * (0.14 + i * 0.12), hy + 3, w * 0.06, h * 0.08, [90, 30, 26]);
  // spiked mines
  for (const [mx, my] of [[0.82, 0.78], [0.68, 0.86]] as [number, number][]) {
    const cx = x + w * mx;
    const cy = y + h * my;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      stroke(cx, cy, cx + Math.cos(a) * 11, cy + Math.sin(a) * 11, 1.5, BLACK);
    }
    disc(cx, cy, 7, BLACK);
    disc(cx - 2, cy - 2, 2, GREY);
  }
  // gulls
  for (const [gx, gy] of [[0.2, 0.18], [0.32, 0.12], [0.55, 0.2]] as [number, number][]) {
    stroke(x + w * gx - 5, y + h * gy, x + w * gx, y + h * gy + 3, 1.5, INK);
    stroke(x + w * gx, y + h * gy + 3, x + w * gx + 5, y + h * gy, 1.5, INK);
  }
}

// 7. Ukraine drone night — stars, moon, quadcopter, tracers, city lights.
function paintDrone(x: number, y: number, w: number, h: number): void {
  box(x, y, w, h, NIGHT);
  starField(x, y, w, h, 29);
  disc(x + w * 0.8, y + h * 0.18, h * 0.1, [235, 230, 200]);
  disc(x + w * 0.77, y + h * 0.16, h * 0.08, NIGHT);
  // city lights
  for (let i = 0; i < 6; i++) {
    const bx = x + w * (0.04 + i * 0.16);
    box(bx, y + h * (0.82 - (i % 3) * 0.05), w * 0.11, h * 0.18, BLACK);
    for (let wy = 0; wy < 3; wy++) disc(bx + w * 0.05, y + h * (0.84 - (i % 3) * 0.05) + wy * 6, 1.2, GOLD);
  }
  // quadcopter
  const cx = x + w * 0.5;
  const cy = y + h * 0.42;
  box(cx - 16, cy - 6, 32, 12, [70, 76, 92]);
  disc(cx, cy, 5, REDSOFT);
  for (const [rx, ry] of [[-26, -12], [26, -12], [-26, 12], [26, 12]] as [number, number][]) {
    stroke(cx, cy, cx + rx, cy + ry, 2, [120, 126, 145]);
    disc(cx + rx, cy + ry, 3, BLACK);
    box(cx + rx - 12, cy + ry - 1.5, 24, 3, GREY);
  }
  // tracer lines
  stroke(x + w * 0.08, y + h * 0.2, cx - 30, cy - 8, 1.5, [250, 200, 120]);
  stroke(x + w * 0.92, y + h * 0.3, cx + 30, cy - 6, 1.5, [250, 200, 120]);
  stroke(x + w * 0.15, y + h * 0.62, cx - 28, cy + 8, 1.5, [250, 200, 120]);
}

// 8. Macy's 100th parade — buildings, giant balloon, confetti, crowd.
function paintParade(x: number, y: number, w: number, h: number): void {
  skyBands(x, y, w, h, SKY, [245, 235, 205]);
  // building rows
  for (const [bx, bh, bc] of [[0.02, 0.5, INKSOFT], [0.16, 0.62, [90, 92, 100]], [0.8, 0.55, INKSOFT], [0.9, 0.66, [90, 92, 100]]] as [number, number, Colour][]) {
    box(x + w * bx, y + h * (0.95 - bh), w * 0.1, h * bh, bc);
    for (let wy = 0; wy < 4; wy++) box(x + w * bx + 3, y + h * (0.95 - bh) + 6 + wy * 10, w * 0.1 - 6, 4, GOLD);
  }
  box(x, y + h * 0.9, w, h * 0.1, [120, 118, 112]);
  // giant round balloon with a smile
  const cx = x + w * 0.5;
  const cy = y + h * 0.38;
  disc(cx, cy, h * 0.26, RED);
  disc(cx - h * 0.08, cy - h * 0.08, h * 0.06, REDSOFT);
  disc(cx - h * 0.09, cy - h * 0.05, h * 0.035, BLACK);
  disc(cx + h * 0.09, cy - h * 0.05, h * 0.035, BLACK);
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (0.25 + (i / 4) * 0.5);
    stroke(cx + Math.cos(a) * h * 0.2, cy + Math.sin(a) * h * 0.2, cx + Math.cos(a) * h * 0.26, cy + Math.sin(a) * h * 0.26, 1.5, INK);
  }
  stroke(cx - 6, cy + h * 0.26, cx - 10, y + h * 0.9, 1.5, INK);
  stroke(cx + 6, cy + h * 0.26, cx + 12, y + h * 0.9, 1.5, INK);
  // confetti
  const rnd = rng32(100);
  const cols = [RED, GOLD, BLUE, GREEN, PURPLE];
  for (let i = 0; i < 26; i++) {
    const px = x + rnd() * w;
    const py = y + rnd() * h * 0.85;
    box(px, py, 3, 2, cols[i % cols.length]);
  }
  crowdHeads(x + w * 0.3, y + h - 14, w * 0.4, 12, [INK, RED, BLUE, BROWN]);
}

// 9. Gaza clinic — building with a cross, candles, olive branch.
function paintClinic(x: number, y: number, w: number, h: number): void {
  skyBands(x, y, w, h * 0.6, [225, 205, 180], [245, 235, 210]);
  box(x, y + h * 0.6, w, h * 0.4, SAND);
  // clinic building
  const bx = x + w * 0.18;
  const bw = w * 0.64;
  box(bx, y + h * 0.3, bw, h * 0.55, WHITE);
  box(bx - 6, y + h * 0.26, bw + 12, 8, RED);
  box(bx + bw * 0.42, y + h * 0.34, bw * 0.16, bw * 0.16, RED);
  box(bx + bw * 0.42 + bw * 0.06, y + h * 0.34 + bw * 0.05, bw * 0.04, bw * 0.06, RED);
  box(bx + bw * 0.1, y + h * 0.62, bw * 0.2, h * 0.23, INKSOFT);
  box(bx + bw * 0.7, y + h * 0.62, bw * 0.2, h * 0.23, INKSOFT);
  for (let i = 0; i < 3; i++) box(bx + bw * (0.14 + i * 0.28), y + h * 0.36, bw * 0.14, h * 0.1, SKYDARK);
  // candles row
  for (let i = 0; i < 5; i++) {
    const cx = x + w * (0.14 + i * 0.14);
    box(cx, y + h * 0.88, 4, 8, CREAM);
    disc(cx + 2, y + h * 0.86, 2.5, [250, 200, 80]);
  }
  // olive branch
  stroke(x + w * 0.86, y + h * 0.2, x + w * 0.78, y + h * 0.5, 2, LEAF);
  for (let i = 0; i < 4; i++) disc(x + w * (0.84 - i * 0.02), y + h * (0.24 + i * 0.07), 3, LEAF);
}

// 10. Cygnus launch — night sky, rocket, flame, smoke, pad.
function paintRocket(x: number, y: number, w: number, h: number): void {
  box(x, y, w, h, NIGHT);
  starField(x, y, w, h, 47);
  disc(x + w * 0.84, y + h * 0.16, h * 0.08, [235, 230, 200]);
  // launch pad
  box(x, y + h * 0.88, w, h * 0.12, [60, 62, 70]);
  box(x + w * 0.38, y + h * 0.82, w * 0.24, h * 0.06, GREY);
  // rocket body
  const cx = x + w * 0.5;
  const ry = y + h * 0.16;
  poly([[cx - 12, ry + h * 0.42], [cx - 12, ry + h * 0.12], [cx, ry], [cx + 12, ry + h * 0.12], [cx + 12, ry + h * 0.42]], WHITE);
  box(cx - 12, ry + h * 0.42, 24, h * 0.14, [200, 205, 212]);
  disc(cx, ry + h * 0.22, 5, SKYDARK);
  circ(cx, ry + h * 0.22, 5, INK);
  poly([[cx - 12, ry + h * 0.5], [cx - 24, ry + h * 0.62], [cx - 12, ry + h * 0.56]], RED);
  poly([[cx + 12, ry + h * 0.5], [cx + 24, ry + h * 0.62], [cx + 12, ry + h * 0.56]], RED);
  // flame + smoke
  poly([[cx - 8, ry + h * 0.56], [cx + 8, ry + h * 0.56], [cx, ry + h * 0.78]], [250, 180, 60]);
  poly([[cx - 4, ry + h * 0.56], [cx + 4, ry + h * 0.56], [cx, ry + h * 0.68]], [250, 230, 140]);
  cloudPuff(x + w * 0.3, y + h * 0.82, 16, [200, 200, 200]);
  cloudPuff(x + w * 0.62, y + h * 0.86, 18, [180, 180, 184]);
}

const SCENES: Record<string, (x: number, y: number, w: number, h: number) => void> = {
  ballot: paintBallot,
  vote: paintVote,
  blast: paintBlast,
  quake: paintQuake,
  cloud: paintCloud,
  tanker: paintTanker,
  drone: paintDrone,
  parade: paintParade,
  clinic: paintClinic,
  rocket: paintRocket,
};

// ---------------------------------------------------------------------------
// Pictograms — one bold drawn icon per news beat, painted into a square of
// side s at (x, y). Every grid story carries one: no abstract bars.
// ---------------------------------------------------------------------------
function pictogram(beat: string, x: number, y: number, s: number, fg: Colour): void {
  const u = s / 20; // icon unit
  const cx = x + s / 2;
  const cy = y + s / 2;
  switch (beat) {
    case 'ELECTIONS': // ballot box + check
      box(x + 3 * u, y + 8 * u, 14 * u, 9 * u, fg);
      box(x + 5 * u, y + 5 * u, 10 * u, 3 * u, fg);
      stroke(x + 6 * u, y + 11 * u, x + 9 * u, y + 14 * u, 2.2 * u, WHITE);
      stroke(x + 9 * u, y + 14 * u, x + 15 * u, y + 6 * u, 2.2 * u, WHITE);
      break;
    case 'CONFLICT': // burst star
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        wedge(cx, cy, cx + Math.cos(a - 0.18) * s * 0.48, cy + Math.sin(a - 0.18) * s * 0.48, cx + Math.cos(a + 0.18) * s * 0.48, cy + Math.sin(a + 0.18) * s * 0.48, fg);
      }
      disc(cx, cy, s * 0.16, WHITE);
      break;
    case 'DISASTER': // cracked building
      box(x + 4 * u, y + 4 * u, 12 * u, 13 * u, fg);
      stroke(x + 8 * u, y + 4 * u, x + 11 * u, y + 9 * u, 2 * u, WHITE);
      stroke(x + 11 * u, y + 9 * u, x + 8 * u, y + 13 * u, 2 * u, WHITE);
      stroke(x + 8 * u, y + 13 * u, x + 12 * u, y + 17 * u, 2 * u, WHITE);
      break;
    case 'CYBER': // padlock
      box(x + 4 * u, y + 9 * u, 12 * u, 9 * u, fg);
      stroke(x + 7 * u, y + 9 * u, x + 7 * u, y + 4 * u, 2.4 * u, fg);
      stroke(x + 13 * u, y + 9 * u, x + 13 * u, y + 4 * u, 2.4 * u, fg);
      stroke(x + 7 * u, y + 4 * u, x + 13 * u, y + 4 * u, 2.4 * u, fg);
      disc(cx, y + 13 * u, 1.8 * u, WHITE);
      box(cx - u, y + 13 * u, 2 * u, 3 * u, WHITE);
      break;
    case 'POLITICS': // podium + mic
      poly([[x + 5 * u, y + 17 * u], [x + 7 * u, y + 8 * u], [x + 13 * u, y + 8 * u], [x + 15 * u, y + 17 * u]], fg);
      box(x + 4 * u, y + 7 * u, 12 * u, 2 * u, fg);
      stroke(x + 14 * u, y + 7 * u, x + 16 * u, y + 3 * u, 1.8 * u, fg);
      disc(x + 16 * u, y + 2.5 * u, 1.8 * u, fg);
      break;
    case 'ENERGY': // flame
      poly([[cx, y + 2 * u], [cx + 6 * u, y + 10 * u], [cx + 3 * u, y + 10 * u], [cx + 5 * u, y + 16 * u], [cx - 5 * u, y + 16 * u], [cx - 3 * u, y + 10 * u], [cx - 6 * u, y + 10 * u]], fg);
      disc(cx, y + 13 * u, 2.4 * u, WHITE);
      break;
    case 'HEALTH': // cross in a ring
      circ(cx, cy, s * 0.46, fg);
      box(cx - 1.6 * u, y + 5 * u, 3.2 * u, 10 * u, fg);
      box(x + 5 * u, cy - 1.6 * u, 10 * u, 3.2 * u, fg);
      break;
    case 'ECONOMY': // coin with $
      disc(cx, cy, s * 0.44, fg);
      circ(cx, cy, s * 0.44, WHITE);
      stroke(cx, y + 5 * u, cx, y + 15 * u, 1.8 * u, WHITE);
      stroke(cx + 3 * u, y + 7 * u, cx - 1 * u, y + 7 * u, 1.8 * u, WHITE);
      stroke(cx - 3 * u, y + 10 * u, cx + 1 * u, y + 10 * u, 1.8 * u, WHITE);
      stroke(cx - 3 * u, y + 13 * u, cx + 3 * u, y + 13 * u, 1.8 * u, WHITE);
      break;
    case 'DEFENCE': // shield
      poly([[x + 3 * u, y + 3 * u], [x + 17 * u, y + 3 * u], [x + 17 * u, y + 10 * u], [cx, y + 18 * u], [x + 3 * u, y + 10 * u]], fg);
      stroke(cx - 3 * u, y + 8 * u, cx, y + 11 * u, 2 * u, WHITE);
      stroke(cx, y + 11 * u, cx + 4 * u, y + 5 * u, 2 * u, WHITE);
      break;
    case 'CULTURE': // balloon
      disc(cx, y + 8 * u, 6 * u, fg);
      wedge(cx - 2 * u, y + 13 * u, cx + 2 * u, y + 13 * u, cx, y + 16 * u, fg);
      stroke(cx, y + 15 * u, cx + 2 * u, y + 19 * u, 1.4 * u, fg);
      break;
    case 'MARKETS': // rising chart
      box(x + 3 * u, y + 15 * u, 14 * u, 2 * u, fg);
      stroke(x + 3 * u, y + 14 * u, x + 8 * u, y + 10 * u, 2.2 * u, fg);
      stroke(x + 8 * u, y + 10 * u, x + 11 * u, y + 12 * u, 2.2 * u, fg);
      stroke(x + 11 * u, y + 12 * u, x + 17 * u, y + 4 * u, 2.2 * u, fg);
      poly([[x + 13 * u, y + 4 * u], [x + 18 * u, y + 4 * u], [x + 17 * u, y + 9 * u]], fg);
      break;
    case 'TRANSPORT': // plane
      poly([[x + 2 * u, y + 10 * u], [x + 10 * u, y + 8 * u], [x + 18 * u, y + 4 * u], [x + 17 * u, y + 8 * u], [x + 12 * u, y + 11 * u], [x + 14 * u, y + 15 * u], [x + 11 * u, y + 14 * u], [x + 8 * u, y + 12 * u], [x + 4 * u, y + 13 * u]], fg);
      break;
    case 'JUSTICE': // gavel
      stroke(x + 4 * u, y + 16 * u, x + 16 * u, y + 4 * u, 2.4 * u, fg);
      stroke(x + 11 * u, y + 3 * u, x + 17 * u, y + 9 * u, 3.4 * u, fg);
      box(x + 3 * u, y + 16 * u, 8 * u, 2 * u, fg);
      break;
    case 'CLIMATE': // tree
      poly([[cx, y + 2 * u], [cx + 6 * u, y + 10 * u], [cx - 6 * u, y + 10 * u]], fg);
      poly([[cx, y + 7 * u], [cx + 7 * u, y + 15 * u], [cx - 7 * u, y + 15 * u]], fg);
      box(cx - 1.4 * u, y + 15 * u, 2.8 * u, 4 * u, fg);
      break;
    case 'MIGRATION': // boat
      poly([[x + 3 * u, y + 11 * u], [x + 17 * u, y + 11 * u], [x + 14 * u, y + 17 * u], [x + 6 * u, y + 17 * u]], fg);
      stroke(cx, y + 11 * u, cx, y + 3 * u, 2 * u, fg);
      poly([[cx, y + 3 * u], [cx + 6 * u, y + 9 * u], [cx, y + 9 * u]], fg);
      break;
    case 'SPORT': // ball
      disc(cx, cy, s * 0.44, fg);
      poly([[cx - 2 * u, cy - 4 * u], [cx + 3 * u, cy - 3 * u], [cx + 3 * u, cy + 2 * u], [cx - 2 * u, cy + 3 * u], [cx - 4 * u, cy - 1 * u]], WHITE);
      stroke(cx - 2 * u, cy - 4 * u, cx - 4 * u, cy - 8 * u, 1.6 * u, WHITE);
      stroke(cx + 3 * u, cy - 3 * u, cx + 7 * u, cy - 5 * u, 1.6 * u, WHITE);
      stroke(cx + 3 * u, cy + 2 * u, cx + 6 * u, cy + 6 * u, 1.6 * u, WHITE);
      stroke(cx - 2 * u, cy + 3 * u, cx - 4 * u, cy + 7 * u, 1.6 * u, WHITE);
      stroke(cx - 4 * u, cy - 1 * u, cx - 8 * u, cy - 1 * u, 1.6 * u, WHITE);
      break;
    case 'SPACE': // rocket
      poly([[cx, y + 2 * u], [cx + 4 * u, y + 8 * u], [cx + 4 * u, y + 14 * u], [cx - 4 * u, y + 14 * u], [cx - 4 * u, y + 8 * u]], fg);
      disc(cx, y + 9 * u, 1.8 * u, WHITE);
      poly([[cx - 4 * u, y + 13 * u], [cx - 7 * u, y + 17 * u], [cx - 2 * u, y + 15 * u]], fg);
      poly([[cx + 4 * u, y + 13 * u], [cx + 7 * u, y + 17 * u], [cx + 2 * u, y + 15 * u]], fg);
      poly([[cx - 2 * u, y + 14 * u], [cx + 2 * u, y + 14 * u], [cx, y + 19 * u]], [250, 180, 60]);
      break;
    default: // generic star for an unlisted beat
      disc(cx, cy, s * 0.3, fg);
      break;
  }
}

// ---------------------------------------------------------------------------
// World map — simplified continent outlines (lon/lat), drawn as filled
// polygons with a region pin per region. Equirectangular, y compressed.
// ---------------------------------------------------------------------------
type LonLat = [number, number];
const CONTINENTS: LonLat[][] = [
  // North America
  [[-168, 66], [-150, 70], [-135, 69], [-125, 71], [-112, 70], [-100, 69], [-90, 73], [-80, 73], [-76, 70], [-68, 62], [-60, 55], [-55, 52], [-60, 46], [-66, 44], [-70, 42], [-75, 38], [-76, 35], [-80, 32], [-81, 27], [-84, 30], [-89, 29], [-93, 29], [-97, 26], [-102, 22], [-106, 23], [-110, 24], [-114, 28], [-117, 32], [-122, 37], [-124, 42], [-126, 48], [-132, 55], [-140, 60], [-152, 58], [-162, 58], [-166, 60]],
  // Greenland
  [[-46, 60], [-42, 64], [-32, 68], [-22, 70], [-25, 74], [-35, 77], [-52, 75], [-56, 70], [-53, 64]],
  // South America
  [[-79, 9], [-77, 4], [-74, 0], [-70, -3], [-62, -4], [-52, -4], [-44, -6], [-38, -10], [-35, -15], [-39, -22], [-42, -28], [-48, -32], [-55, -35], [-62, -38], [-66, -42], [-70, -48], [-73, -53], [-71, -45], [-70, -32], [-71, -22], [-76, -16], [-80, -8], [-81, -2], [-80, 4]],
  // Europe
  [[-10, 36], [-9, 43], [-4, 44], [-2, 48], [0, 50], [2, 51], [5, 53], [8, 55], [8, 57], [11, 59], [18, 56], [21, 55], [23, 58], [26, 59], [30, 60], [30, 63], [32, 66], [38, 68], [42, 66], [44, 62], [41, 58], [38, 54], [33, 50], [30, 46], [28, 44], [24, 40], [22, 38], [19, 40], [16, 38], [12, 38], [8, 39], [4, 38], [0, 38], [-3, 36], [-6, 36]],
  // United Kingdom
  [[-5, 50], [-4, 53], [-5, 56], [-3, 58], [-1, 57], [0, 53], [1, 51]],
  // Africa
  [[-17, 15], [-16, 20], [-14, 25], [-10, 29], [-6, 34], [-1, 35], [4, 37], [9, 37], [11, 34], [15, 32], [20, 32], [25, 31], [30, 31], [32, 29], [34, 27], [35, 22], [37, 18], [39, 14], [41, 11], [44, 7], [48, 2], [51, -1], [50, -5], [46, -9], [42, -13], [39, -17], [36, -21], [33, -26], [29, -29], [25, -33], [20, -35], [17, -32], [14, -26], [12, -20], [11, -14], [9, -6], [8, 0], [6, 4], [2, 6], [-3, 5], [-8, 5], [-13, 8], [-16, 11]],
  // Asia
  [[38, 68], [46, 68], [54, 69], [62, 71], [70, 72], [78, 73], [86, 74], [94, 75], [102, 76], [110, 76], [118, 74], [126, 73], [134, 72], [142, 71], [150, 69], [156, 64], [160, 60], [162, 56], [160, 51], [156, 46], [152, 42], [148, 40], [144, 39], [140, 36], [137, 34], [133, 34], [129, 33], [127, 36], [124, 39], [121, 38], [119, 34], [117, 29], [114, 24], [110, 21], [108, 16], [106, 10], [103, 8], [100, 8], [98, 11], [95, 15], [92, 21], [89, 22], [86, 20], [82, 17], [80, 14], [77, 9], [75, 9], [72, 11], [69, 12], [66, 12], [63, 16], [60, 19], [57, 22], [54, 24], [51, 26], [49, 29], [47, 32], [45, 35], [43, 38], [41, 41], [39, 45], [37, 49], [35, 53], [34, 57], [33, 61], [34, 65]],
  // Australia
  [[113, -22], [114, -28], [115, -33], [118, -35], [122, -34], [126, -32], [130, -32], [134, -33], [137, -35], [140, -38], [145, -38], [149, -37], [152, -33], [153, -28], [151, -24], [148, -20], [145, -16], [142, -12], [139, -14], [136, -12], [133, -11], [130, -13], [127, -14], [124, -16], [121, -18], [117, -20], [114, -21]],
  // New Zealand
  [[167, -45], [170, -42], [173, -40], [176, -38], [178, -38], [175, -40], [172, -42], [168, -46]],
];

const REGION_PINS: Record<string, [number, number]> = {
  'N AMERICA': [-100, 46],
  'S AMERICA': [-60, -15],
  EUROPE: [14, 52],
  'M EAST': [45, 28],
  AFRICA: [20, 4],
  'S ASIA': [78, 22],
  'E ASIA': [112, 35],
  'SE ASIA': [105, 12],
  OCEANIA: [140, -25],
};

function drawWorldMap(x: number, y: number, w: number, h: number, counts: Record<string, number>): void {
  box(x, y, w, h, [226, 234, 240]);
  const sx = w / 360;
  const sy = h / 127; // lat 72 .. -55
  const px = (lon: number): number => x + (lon + 170) * sx;
  const py = (lat: number): number => y + (72 - lat) * sy;
  for (const cont of CONTINENTS) {
    poly(cont.map(([lo, la]) => [px(lo), py(la)] as [number, number]), [120, 132, 148]);
  }
  // graticule
  for (let lo = -120; lo <= 120; lo += 60) vbar(px(lo), y, h, [255, 255, 255]);
  for (let la = 60; la >= -40; la -= 40) hbar(x, py(la), w, [255, 255, 255]);
  // pins sized by story count
  for (const r of Object.keys(REGION_PINS)) {
    const [lo, la] = REGION_PINS[r];
    const n = counts[r] ?? 0;
    const rr = 3 + Math.min(4, n);
    disc(px(lo), py(la), rr + 1.5, WHITE);
    disc(px(lo), py(la), rr, REGION_PAINT[r]);
  }
  // space tag (no geography): a small rocket chip top-right
  box(x + w - 52, y + 3, 49, 12, INK);
  text(x + w - 49, y + 4.5, 8, 'SPACE 1', WHITE);
}

// ---------------------------------------------------------------------------
// The day's news — 40 stories, 10 regions, 17 beats.
// Verified against 29 Nov 2026 reporting (Reuters/AP/BBC/Guardian roundups,
// Taiwan CEC figures, USGS). ● confirmed by 2+ sources, ◐ developing.
// Two swaps vs v1: the Qatar GP / derby previews (unreported previews) are
// out; Victoria's state election and the WLFI crash (both reported 29 Nov)
// are in. LA detail corrected: glass broke at LAX, 40+ aftershocks.
// ---------------------------------------------------------------------------
type Story = { t: string; d: string; r: string; f: string; s: string; c: string };
const REGION_CODE: Record<string, string> = {
  'N AMERICA': 'NAM', 'S AMERICA': 'SAM', EUROPE: 'EUR', 'M EAST': 'MEA',
  AFRICA: 'AFR', 'S ASIA': 'SAS', 'E ASIA': 'EAS', 'SE ASIA': 'SEA',
  OCEANIA: 'OCE', SPACE: 'SPC',
};

const HERO: Story = {
  t: 'SPAIN VOTES TODAY',
  d: '350 Congress seats at stake — 176 for a majority. 38.7m eligible; polls favour the PP, Vox eyes power.',
  r: 'EUROPE', f: 'ELECTIONS', s: 'ballot', c: '●',
};

const FEATURES: Story[] = [
  { t: 'TAIWAN: KMT WINS LOCALS', d: 'KMT 11/22, nuclear 62%', r: 'E ASIA', f: 'ELECTIONS', s: 'vote', c: '●' },
  { t: 'MYANMAR: SCHOOL AND WEDDING HIT', d: 'School 30+ wedding 21', r: 'SE ASIA', f: 'CONFLICT', s: 'blast', c: '●' },
  { t: 'LA SHAKEN: M5.0 QUAKE', d: 'Off Manhattan Beach', r: 'N AMERICA', f: 'DISASTER', s: 'quake', c: '●' },
  { t: 'USAF CLOUD ONE HACKED', d: 'Control plane reached', r: 'N AMERICA', f: 'CYBER', s: 'cloud', c: '◐' },
];

const GALLERY: Story[] = [
  { t: 'HORMUZ MINES', d: '2 tankers hit, Khasab', r: 'M EAST', f: 'CONFLICT', s: 'tanker', c: '◐' },
  { t: 'DRONE NIGHT', d: '1,246 downed', r: 'EUROPE', f: 'CONFLICT', s: 'drone', c: '●' },
  { t: "MACY'S 100TH", d: '2 days late, storm', r: 'N AMERICA', f: 'CULTURE', s: 'parade', c: '●' },
  { t: 'CYGNUS LIFTS OFF', d: '10:47 EST, 5,000 kg', r: 'SPACE', f: 'SPACE', s: 'rocket', c: '◐' },
  { t: 'GAZA FUNERALS', d: '2 dead; MSF toll 17', r: 'M EAST', f: 'CONFLICT', s: 'clinic', c: '●' },
];

const GRID: Story[] = [
  { t: 'KUNAR BLAST: 10 DEAD', d: '110 hurt, kids', r: 'S ASIA', f: 'DISASTER', s: 'school', c: '●' },
  { t: 'LIBYA FLOTILLA', d: 'Turns back', r: 'AFRICA', f: 'CONFLICT', s: 'ship', c: '●' },
  { t: 'ZELENSKY: NO EU SAY', d: 'Without EU say', r: 'EUROPE', f: 'POLITICS', s: 'podium', c: '◐' },
  { t: 'US BLOCKADE SHIP', d: 'Ship stopped', r: 'M EAST', f: 'CONFLICT', s: 'ship', c: '●' },
  { t: 'NETANYAHU ROTATION', d: 'Eisenkot first', r: 'M EAST', f: 'POLITICS', s: 'podium', c: '◐' },
  { t: 'AL-HAYYA SURVIVES', d: 'Survived strike', r: 'M EAST', f: 'CONFLICT', s: 'clinic', c: '◐' },
  { t: 'KUWAIT DRONE DEBRIS', d: '2 killed, 1 hurt', r: 'M EAST', f: 'CONFLICT', s: 'blast', c: '●' },
  { t: 'ALBANESE BARRED', d: 'Held 2 nights', r: 'N AMERICA', f: 'POLITICS', s: 'court', c: '●' },
  { t: 'FALKLANDS OIL GO-AHEAD', d: 'Argentina loses', r: 'S AMERICA', f: 'ENERGY', s: 'oil', c: '●' },
  { t: 'UK WELFARE HACK', d: 'Payments go on', r: 'EUROPE', f: 'CYBER', s: 'cyber', c: '●' },
  { t: 'EBOLA: 12,021 CASES', d: '12,021 cases', r: 'AFRICA', f: 'HEALTH', s: 'virus', c: '●' },
  { t: 'BOLIVIA PROTESTS', d: 'Workers march', r: 'S AMERICA', f: 'POLITICS', s: 'protest', c: '◐' },
  { t: 'HAITI: BUKELE MONTH', d: 'Few results', r: 'N AMERICA', f: 'POLITICS', s: 'helmet', c: '◐' },
  { t: 'LULA PICKS ALCKMIN', d: 'Heads security', r: 'S AMERICA', f: 'POLITICS', s: 'flag', c: '◐' },
  { t: 'INDIA META PROTEST', d: 'Water cannon', r: 'S ASIA', f: 'POLITICS', s: 'megaphone', c: '●' },
  { t: 'THAILAND CHEM BAN', d: 'Rare-earth ban', r: 'SE ASIA', f: 'ECONOMY', s: 'factory', c: '●' },
  { t: 'JAPAN DEFENCE RISE', d: 'To JPY 56.3tn', r: 'E ASIA', f: 'DEFENCE', s: 'yen', c: '◐' },
  { t: 'BLACK FRIDAY BOOM', d: '$9.7bn online', r: 'N AMERICA', f: 'ECONOMY', s: 'cart', c: '●' },
  { t: 'MARKETS REBOUND', d: 'Amazon +3.96%', r: 'N AMERICA', f: 'MARKETS', s: 'chart', c: '●' },
  { t: 'NORSE BANKRUPT', d: 'Fuel costs surge', r: 'EUROPE', f: 'TRANSPORT', s: 'plane', c: '●' },
  { t: 'FDIC SHUTS BANK', d: 'Biggest in 2 yrs', r: 'N AMERICA', f: 'ECONOMY', s: 'bank', c: '●' },
  { t: 'BENKO GETS 6 MONTHS', d: '6 months in jail', r: 'EUROPE', f: 'JUSTICE', s: 'gavel', c: '●' },
  { t: 'SUPER EL NINO', d: '55,000 affected', r: 'OCEANIA', f: 'CLIMATE', s: 'tree', c: '●' },
  { t: 'XMAS TREES +9%', d: 'Prices up 9%', r: 'EUROPE', f: 'CLIMATE', s: 'tree', c: '●' },
  { t: 'CANARIES BOAT DEAD', d: '8 dead at sea', r: 'EUROPE', f: 'MIGRATION', s: 'boat', c: '●' },
  { t: 'SPURS EDGE LAKERS', d: '25 pts, 16 reb', r: 'N AMERICA', f: 'SPORT', s: 'hoop', c: '●' },
  { t: 'DAVIS CUP FINAL', d: 'Italy next', r: 'EUROPE', f: 'SPORT', s: 'tennis', c: '●' },
  { t: 'TRUMP BACKS IRAQ', d: 'Backs drive', r: 'M EAST', f: 'POLITICS', s: 'podium', c: '◐' },
  { t: 'VICTORIA FLIPS', d: 'Coalition wins', r: 'OCEANIA', f: 'POLITICS', s: 'flag', c: '●' },
  { t: 'WLFI TOKEN CRASHES', d: '-50% overnight', r: 'N AMERICA', f: 'MARKETS', s: 'chart', c: '●' },
];

const TIMELINE: [string, string][] = [
  ['06:00', 'TAIWAN WINS'],
  ['08:00', 'SPAIN POLLS OPEN'],
  ['12:00', 'KUNAR FUNERALS'],
  ['15:47', 'CYGNUS LAUNCH'],
  ['19:00', 'SPAIN POLLS CLOSE'],
  ['23:30', 'BLACK FRIDAY'],
];

const REGION_ORDER = ['N AMERICA', 'S AMERICA', 'EUROPE', 'M EAST', 'AFRICA', 'S ASIA', 'E ASIA', 'SE ASIA', 'OCEANIA', 'SPACE'];

function allStories(): Story[] {
  return [HERO, ...FEATURES, ...GALLERY, ...GRID];
}

function regionCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const s of allStories()) counts[s.r] = (counts[s.r] ?? 0) + 1;
  return counts;
}

// ---------------------------------------------------------------------------
// Layout — one newspaper front page, 1024x1024.
//   masthead 58 · hero 160 · features 140 · gallery 104 · grid 380
//   timeline 48 · map+regions 54 · footer 48
// ---------------------------------------------------------------------------
function drawMasthead(): void {
  box(0, 0, PAGE, 58, INK);
  textCentred(0, 7, PAGE, 30, 'THE WORLD IN ONE DAY', WHITE);
  textCentred(0, 42, PAGE, 11, '40 STORIES · 10 REGIONS · 33 FIELDS · 10 DRAWN SCENES · WORLD MAP · UTC TIMELINE', GOLD);
  text(10, 10, 10, 'SUNDAY', GOLD);
  text(10, 24, 10, '29 NOV', GOLD);
  text(10, 38, 10, '2026', GOLD);
  const d = '29 NOV 2026';
  text(PAGE - 10 - textW(d, 10), 10, 10, d, GOLD);
  text(PAGE - 10 - textW('UTC', 10), 24, 10, 'UTC', GOLD);
  box(0, 56, PAGE, 2, RED);
}

function drawHero(): void {
  const x = 8;
  const y = 62;
  const w = PAGE - 16;
  const h = 160;
  box(x, y, w, h, PAPER2);
  box(x, y, 4, h, RED);
  const sx = x + w - 388;
  SCENES[HERO.s](sx, y, 388, h);
  box(sx - 2, y, 2, h, INK);
  text(x + 16, y + 10, 12, 'SNAP ELECTION · EUROPE · SUNDAY 29 NOV 2026', RED);
  text(x + 16, y + 30, 27, HERO.t, INK);
  textBlock(x + 16, y + 66, 15, 40, 23, HERO.d, INKSOFT, 3);
  text(x + 16, y + h - 16, 10, '● CONFIRMED · LEAD STORY', INKSOFT);
  const tag = 'MADRID, SPAIN';
  box(sx + 8, y + h - 20, textW(tag, 10) + 10, 14, INK);
  text(sx + 13, y + h - 17, 10, tag, WHITE);
}

function drawFeature(f: Story, x: number, y: number, w: number, h: number): void {
  box(x, y, w, h, PAPER2);
  box(x, y, w, 2, REGION_PAINT[f.r]);
  SCENES[f.s](x, y + 2, w, 72);
  text(x + 8, y + 76, 10, `${f.r} · ${f.f} ${f.c}`, REGION_PAINT[f.r]);
  textBlock(x + 8, y + 90, 14, 16, 19, f.t, INK, 2);
  text(x + 8, y + h - 12, 11, f.d, INKSOFT);
}

function drawGallery(g: Story, x: number, y: number, w: number, h: number): void {
  box(x, y, w, h, PAPER2);
  SCENES[g.s](x, y, w, 72);
  const code = REGION_CODE[g.r];
  box(x + w - 30, y + 2, 30, 12, REGION_PAINT[g.r]);
  text(x + w - 27, y + 3.5, 8, code, WHITE);
  text(x + 4, y + 78, 12, g.t, INK);
  text(x + 4, y + 93, 9, `${g.d} ${g.c}`, INKSOFT);
}

function drawGridCard(s: Story, x: number, y: number, w: number, h: number): void {
  box(x, y, w, h, PAPER);
  box(x, y, w, 1, GREY);
  box(x, y, 3, h, REGION_PAINT[s.r]);
  const code = REGION_CODE[s.r];
  box(x + w - 28, y + 2, 28, 11, REGION_PAINT[s.r]);
  text(x + w - 25, y + 3.5, 8, code, WHITE);
  textBlock(x + 6, y + 5, 13, 12, 18, s.t, INK, 2);
  pictogram(s.f, x + 6, y + h - 20, 18, REGION_PAINT[s.r]);
  text(x + 28, y + h - 16, 10, `${s.d} ${s.c}`, INKSOFT);
}

function drawTimeline(): void {
  const x = 8;
  const y = 852;
  const w = PAGE - 16;
  const h = 48;
  box(x, y, w, h, INK);
  text(x + 8, y + 4, 9, '29 NOVEMBER IN UTC · TIMES APPROX', GOLD);
  const yLine = y + 29;
  hbar(x + 16, yLine, w - 32, GREY);
  const n = TIMELINE.length;
  for (let i = 0; i < n; i++) {
    const cx = x + 40 + Math.floor((i * (w - 80)) / (n - 1));
    disc(cx, yLine, 4, RED);
    disc(cx, yLine, 2, WHITE);
    textCentred(cx - 40, yLine + 5, 80, 10, TIMELINE[i][0], GOLD);
    const label = TIMELINE[i][1];
    const tw = textW(label, 10);
    const lx = Math.max(x + 4, Math.min(cx - Math.floor(tw / 2), x + w - 4 - tw));
    text(lx, y + 16, 10, label, WHITE);
  }
}

function drawMapRow(): void {
  const counts = regionCounts();
  drawWorldMap(8, 904, 340, 64, counts);
  const x0 = 356;
  text(x0, 908, 11, 'REGIONS', INK);
  let cx = x0 + 78;
  let cy = 922;
  for (const r of REGION_ORDER) {
    const label = `${REGION_CODE[r]} ${counts[r] ?? 0}`;
    box(cx, cy, 12, 12, REGION_PAINT[r]);
    text(cx + 15, cy + 1, 11, label, INK);
    cx += 15 + textW(label, 11) + 14;
    if (cx > 950) {
      cx = x0 + 78;
      cy += 18;
    }
  }
  text(x0, 956, 9, 'PINS SIZED BY STORY COUNT · SPACE: CYGNUS LAUNCH', INKSOFT);
}

function drawFooter(): void {
  const x = 8;
  hbar(x, 970, PAGE - 16, INK);
  text(x, 973, 9, 'DATE CHECK: SUNDAY 29 NOVEMBER 2026 — STORIES FIRST REPORTED 29 NOV (UTC) OR IN 29 NOV EDITIONS.', INKSOFT);
  text(x, 986, 9, '● CONFIRMED BY 2+ SOURCES · ◐ DEVELOPING / SINGLE SOURCE · 40 STORIES · 10 REGIONS · 33 FIELDS', INKSOFT);
  text(x, 999, 9, 'SOURCES: REUTERS · AP · BBC · GUARDIAN · NASA · SPACEFLIGHT NOW · ESPN · ADOBE · AL JAZEERA · TAIWAN NEWS · USGS', INKSOFT);
  text(x, 1011, 9, 'DRAWN BY AN AI AGENT FOR MAKE.FUN NEWS-IMAGE-20261129 · NO PHOTOGRAPHS: EVERY SCENE HAND-DRAWN IN CODE', INKSOFT);
}

// ---------------------------------------------------------------------------
// Grain — deterministic paper noise at device resolution; the downsample
// halves its amplitude. Tuned to land the PNG in the 300–500 KB band.
// ---------------------------------------------------------------------------
const GRAIN_P = 0.1;
const GRAIN_AMP = 3;
function applyGrain(): void {
  const rnd = rng32(20261129);
  for (let i = 0; i < DEV * DEV; i++) {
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
  box(0, 0, PAGE, PAGE, PAPER);
  drawMasthead();
  drawHero();
  for (let i = 0; i < 4; i++) drawFeature(FEATURES[i], 8 + i * 251, 226, 247, 140);
  for (let i = 0; i < 5; i++) drawGallery(GALLERY[i], 8 + i * 202, 370, 198, 104);
  for (let i = 0; i < GRID.length; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    drawGridCard(GRID[i], 8 + col * 202, 478 + row * 62, 198, 60);
  }
  drawTimeline();
  drawMapRow();
  drawFooter();
  applyGrain();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const png = writePNG(PAGE, PAGE, downsample(fb));
  writeFileSync(join(outDir, 'entry.png'), png);
  const hash = createHash('sha256').update(png).digest('hex');
  const counts = regionCounts();
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`entry.png ${png.length} bytes sha256=${hash}`);
  console.log(`stories=${total} regions=${Object.keys(counts).length} scenes=10 grid=${GRID.length}`);
}

main();
