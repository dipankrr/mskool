// Turns the brand SVGs into the PNG files the apps use.
// Run from the repo root:  pnpm brand:build
//
// brand/app-icon.svg          -> icon, Android adaptive layers, favicon
// brand/bookie/mascot.svg     -> splash screen image, and Bookie on family Home
// brand/bookie/bookie-mono.svg -> Android themed (monochrome) icon
//
// Android needs the icon in two layers. The layer named "background" (and "doodles",
// if present) becomes the back layer; everything else becomes the front layer,
// shrunk to fit Android's safe circle. Keep the "background" layer name in Figma.
//
// Figma's "Copy as SVG" drops layer names, so a fresh copy has no id attributes.
// After pasting a new export, re-add them by hand:
//   background -> the full-canvas rect/path behind everything  (id="background")
//   doodles    -> the faint pattern group                      (id="doodles")

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const mobile = path.join(root, 'apps/mobile/assets/images');
const read = (rel) => fs.readFileSync(path.join(here, rel), 'utf8');

function render(svg, width, background) {
  const r = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    background,
    font: { loadSystemFonts: true },
  });
  return r.render().asPng();
}

function save(file, png) {
  fs.writeFileSync(file, png);
  console.log('  ' + path.relative(root, file).replaceAll('\\', '/'));
}

// Find an element by id (e.g. <g id="background">...</g> or <rect id="background"/>),
// including all of its children. Returns [start, end] or null.
function findById(svg, id) {
  const m = new RegExp(`<([a-zA-Z]+)\\b[^>]*\\bid="${id}"[^>]*>`).exec(svg);
  if (!m) return null;
  const tag = m[1];
  const start = m.index;
  if (m[0].endsWith('/>')) return [start, start + m[0].length];
  const re = new RegExp(`<${tag}\\b[^>]*?(/?)>|</${tag}>`, 'g');
  re.lastIndex = start + m[0].length;
  let depth = 1, t;
  while ((t = re.exec(svg))) {
    if (t[0].startsWith('</')) depth--;
    else if (t[1] !== '/') depth++;
    if (depth === 0) return [start, t.index + t[0].length];
  }
  throw new Error(`Could not find the end of the "${id}" layer`);
}

function splitLayers(svg) {
  const open = svg.match(/<svg\b[^>]*>/)[0];
  const close = svg.lastIndexOf('</svg>');
  let inner = svg.slice(svg.indexOf(open) + open.length, close);
  const defs = (inner.match(/<defs>[\s\S]*?<\/defs>/) || [''])[0];
  inner = inner.replace(defs, '');
  const back = [];
  for (const id of ['background', 'doodles']) {
    const at = findById(inner, id);
    if (!at) continue;
    back.push(inner.slice(at[0], at[1]));
    inner = inner.slice(0, at[0]) + inner.slice(at[1]);
  }
  if (!back.length) throw new Error('app-icon.svg has no layer named "background". Rename the background layer in Figma to "background".');
  return { open, defs, back: back.join('\n'), front: inner };
}

// Shrink the front layer so all of it sits inside Android's safe circle
// (a 66dp circle on the 108dp canvas, about 61% of the width).
function fitFront({ open, defs, front }, size = 1024) {
  // Measure what is actually drawn (blurs and clipped shapes make SVG bounding boxes unreliable).
  const probe = new Resvg(`${open}${defs}${front}</svg>`, { fitTo: { mode: 'width', value: size } }).render();
  const { width: w, height: h, pixels } = probe;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (pixels[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const k = 1024 / w; // probe pixels -> SVG units, assuming a 1024-wide icon
  const box = { x: x0 * k, y: y0 * k, width: (x1 - x0) * k, height: (y1 - y0) * k };
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const halfDiag = Math.hypot(box.width, box.height) / 2;
  const scale = Math.min(1, (0.31 * size) / halfDiag);
  return `${open}${defs}<g transform="translate(${size / 2} ${size / 2}) scale(${scale.toFixed(4)}) translate(${-cx} ${-cy})">${front}</g></svg>`;
}

console.log('Building brand icons');
const icon = read('app-icon.svg');
const layers = splitLayers(icon);

save(path.join(mobile, 'icon.png'), render(icon, 1024, '#FFFFFF'));
save(path.join(mobile, 'favicon.png'), render(icon, 48, '#FFFFFF'));
save(path.join(mobile, 'android-icon-background.png'), render(`${layers.open}${layers.defs}${layers.back}</svg>`, 1024, '#FFFFFF'));
save(path.join(mobile, 'android-icon-foreground.png'), render(fitFront(layers), 1024));

const mono = splitLayers(`${read('bookie/bookie-mono.svg').replace('<path id="silhouette"', '<g id="background"/><path id="silhouette"')}`);
save(path.join(mobile, 'android-icon-monochrome.png'), render(fitFront(mono), 1024));

save(path.join(mobile, 'splash-icon.png'), render(read('bookie/mascot.svg'), 1024));
save(path.join(mobile, 'bookie.png'), render(read('bookie/mascot.svg'), 436));
console.log('Done. The phone shows a new icon only after a new app build (EAS), not an over-the-air update.');
