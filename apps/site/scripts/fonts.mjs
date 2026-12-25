// Trims the text fonts to what the site actually draws. Runs on the wider source files in
// fonts-src/ and writes src/fonts/*.woff2, src/styles/fonts.css and src/hero-fonts.json.
//
//   node scripts/fonts.mjs --check   (runs before every build) fails if the copy uses a Hindi or
//                                    Bengali word, or a Latin character, the fonts were not made for
//   HB=<folder with node_modules> node scripts/fonts.mjs      regenerates everything
//
// The tools are not project dependencies (to keep the lockfile untouched). To regenerate:
//   mkdir /tmp/hb && cd /tmp/hb && npm init -y && npm i subset-font@2
//   HB=/tmp/hb node scripts/fonts.mjs
//
// Why words and not letters: Bengali and Devanagari join letters into conjuncts, and keeping every
// possible conjunct makes each file 65-90 KB. We shape the site's own words with HarfBuzz (what
// Chrome uses), keep only the shapes that come out, then shape every word again with the trimmed
// font and stop if a single glyph differs.
//
// fonts-src/ Anek files hold the letters used in Nov 2026, pinned to three cuts: 85% wide / 700,
// 100% / 400, 100% / 600. If the check reports a letter they lack, cut new ones from
// https://github.com/google/fonts/tree/main/ofl/anekbangla (and anekdevanagari).
// The Latin files come from scripts/latin-fonts.mjs.
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "fonts-src");
const OUT = path.join(root, "src/fonts");
const OUT_CSS = path.join(root, "src/styles/fonts.css");
const OUT_HERO = path.join(root, "src/hero-fonts.json");
const MANIFEST = path.join(root, "scripts/fonts-used.json");

// The full stop "।" (U+0964) sits in the Devanagari block but Bengali uses it too.
const INDIC = {
  "Anek Bangla": { file: "AnekBangla", re: /[\u0980-\u09ff\u0964\u0965\u200c\u200d]+/g, lang: "bn" },
  "Anek Devanagari": { file: "AnekDevanagari", re: /[\u0900-\u097f\u200c\u200d]+/g, lang: "hi" },
};
const CUTS = [
  { tag: "display", weight: 700, stretch: "85%" },
  { tag: "text", weight: 400, stretch: "100%" },
  { tag: "text-bold", weight: 600, stretch: "100%" },
];
const LATIN = [
  { family: "Clash Grotesk", file: "ClashGrotesk", weights: [400, 500, 600, 700] },
  { family: "IBM Plex Mono", file: "IBMPlexMono", weights: [400, 500, 600] },
  { family: "Kalam", file: "Kalam", weights: [400, 700] },
];
// Plain ASCII plus the punctuation that arrives as HTML entities or in edited copy.
const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join("") + "\u00a0–—‘’“”•";

function walk(dir) { return readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; }); }
const read = (f) => readFileSync(path.join(root, f), "utf8");
const all = walk(path.join(root, "src")).filter((f) => /\.(astro|ts|js)$/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
const wordsIn = (s, re) => [...new Set(s.match(re) || [])].sort();
const used = {
  // Latin letters and punctuation outside plain ASCII: rupee, dashes, quotes, middle dot...
  latin: [...new Set([...all].filter((c) => { const p = c.codePointAt(0); return p > 0x7e && (p < 0x900 || (p >= 0x2010 && p < 0x2600)); }))].sort().join(""),
  bn: wordsIn(all, INDIC["Anek Bangla"].re),
  hi: wordsIn(all, INDIC["Anek Devanagari"].re),
};
// The hero headline and the language switch labels are embedded in the page itself.
const heroCopy = (lang) => { const s = read(`src/i18n/${lang}.ts`); return /"?hero"?: \{([\s\S]*?)\]/.exec(s)[1] + /"suf": "([^"]*)"/.exec(s)[1]; };
used.hero = {
  en: [...new Set(heroCopy("en").replace(/"(pre|words|suf)":|[",\n[\]]/g, ""))].sort().join(""),
  bn: heroCopy("bn").replace(/"(pre|words|suf)":|["\n[\]]/g, "").replace(/\s+/g, " ").trim(),
  hi: heroCopy("hi").replace(/"(pre|words|suf)":|["\n[\]]/g, "").replace(/\s+/g, " ").trim(),
};
// The two hero buttons and the two menu links. Without their font on the first paint, the Hindi link wraps to a second
// line and the phone below jumps when the font arrives; and laying out Bengali or Hindi with no
// font at hand makes the browser search the whole system for one, which is slow.
const t = (lang, key) => new RegExp(`"${key}": "([^"]*)"`).exec(read(`src/i18n/${lang}.ts`))[1];
used.cta = Object.fromEntries(["en", "bn", "hi"].map((l) => [l, ["cta", "seeday", "nav.modules", "nav.pricing"].map((k) => t(l, k)).join(" ")]));
const LABEL = /LANG_LABEL[^{]*\{([^}]*)\}/.exec(read("src/i18n/index.ts"))[1];

if (process.argv.includes("--check")) {
  const have = JSON.parse(readFileSync(MANIFEST, "utf8"));
  const bad = [];
  for (const k of ["bn", "hi"]) { const h = new Set(have[k]); bad.push(...used[k].filter((w) => !h.has(w))); }
  bad.push(...[...used.latin].filter((c) => !have.latin.includes(c)));
  for (const l of ["en", "bn", "hi"]) if (used.hero[l] !== have.hero[l] || used.cta[l] !== have.cta[l]) bad.push(`(${l} hero headline or buttons changed)`);
  if (bad.length) {
    console.error(`fonts: not in the trimmed fonts: ${bad.join(" ")}\nRegenerate: see the top of scripts/fonts.mjs`);
    process.exit(1);
  }
  console.log(`fonts: ${used.bn.length} Bengali and ${used.hi.length} Hindi words, all present`);
  process.exit(0);
}

if (!process.env.HB) { console.error("Set HB (see the top of this file)."); process.exit(1); }
const req = createRequire(path.join(path.resolve(process.env.HB), "package.json"));
const fontverter = createRequire(req.resolve("subset-font"))("fontverter");
const hbDir = path.join(path.resolve(process.env.HB), "node_modules/harfbuzzjs/dist");
const x = (await WebAssembly.instantiate(readFileSync(path.join(hbDir, "harfbuzz-subset.wasm")))).instance.exports;
x._initialize();
const hbjs = await loadShaper();
const TAG = (s) => [...s].reduce((a, c) => (a << 8) + c.charCodeAt(0), 0);
const heap = () => new Uint8Array(x.memory.buffer);

/** Subset by characters plus exact glyph ids; closure=false keeps no other conjuncts. */
function subset(ttf, chars, gids, closure) {
  const input = x.hb_subset_input_create_or_fail();
  const buf = x.malloc(ttf.byteLength); heap().set(ttf, buf);
  const blob = x.hb_blob_create(buf, ttf.byteLength, 2, 0, 0);
  const face = x.hb_face_create(blob, 0);
  const feats = x.hb_subset_input_set(input, 6); x.hb_set_clear(feats); x.hb_set_invert(feats);
  // 0x1 drops hinting (phones ignore it); 0x200 turns off layout closure.
  x.hb_subset_input_set_flags(input, 0x1 | (closure ? 0 : 0x200));
  const u = x.hb_subset_input_unicode_set(input); for (const c of chars) x.hb_set_add(u, c.codePointAt(0));
  const g = x.hb_subset_input_glyph_set(input); for (const id of gids) x.hb_set_add(g, id);
  const res = x.hb_subset_or_fail(face, input);
  if (!res) throw new Error("subset failed");
  const b = x.hb_face_reference_blob(res), at = x.hb_blob_get_data(b, 0), len = x.hb_blob_get_length(b);
  const out = Buffer.from(heap().subarray(at, at + len));
  x.hb_blob_destroy(b); x.hb_face_destroy(res); x.hb_face_destroy(face); x.hb_blob_destroy(blob); x.hb_subset_input_destroy(input); x.free(buf);
  return out;
}
const toWoff2 = (ttf) => fontverter.convert(ttf, "woff2", "truetype");
const source = async (name) => new Uint8Array(await fontverter.convert(readFileSync(path.join(SRC, name)), "truetype"));

/** Trim an Indic cut to these words plus these Latin characters, then prove nothing changed. */
async function cutIndic(name, words, latin) {
  const ttf = await source(name), before = hbjs(ttf), gids = new Set();
  for (const w of [...words, ...latin]) for (const id of before.touched(w)) gids.add(id);
  const out = subset(ttf, [...new Set(words.join("") + latin)], gids, false);
  const after = hbjs(new Uint8Array(out));
  for (const w of [...words, ...latin]) if (before.draw(w) !== after.draw(w)) throw new Error(`${name}: "${w}" draws differently after trimming`);
  return toWoff2(out);
}

const kb = (b) => (b.length / 1024).toFixed(1) + " KB";
let css = "/* Generated by scripts/fonts.mjs. Do not edit. */\n";
for (const f of LATIN) for (const w of f.weights) {
  const name = `${f.file}-${w}.woff2`;
  const out = await toWoff2(subset(await source(name), ASCII + used.latin, [], true));
  writeFileSync(path.join(OUT, name), out); console.log(name, kb(out));
  css += `@font-face{font-family:"${f.family}";src:url("../fonts/${name}") format("woff2");font-weight:${w};font-style:normal;font-display:swap}\n`;
}
for (const [family, s] of Object.entries(INDIC)) for (const c of CUTS) {
  const name = `${s.file}-${c.tag}.woff2`;
  const out = await cutIndic(name, used[s.lang], ASCII + [...used.latin].filter((ch) => "₹–—‘’“”…·×•".includes(ch)).join(""));
  writeFileSync(path.join(OUT, name), out); console.log(name, kb(out));
  css += `@font-face{font-family:"${family}";src:url("../fonts/${name}") format("woff2");font-weight:${c.weight};font-stretch:${c.stretch};font-style:normal;font-display:swap}\n`;
}
writeFileSync(OUT_CSS, css);

// Embedded in the page: headline letters (one language each) and the two language labels.
const face = (family, buf, extra) => `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${buf.toString("base64")}) format("woff2");${extra}}`;
const hero = {};
hero.en = face("Hero", await toWoff2(subset(await source("ClashGrotesk-600.woff2"), used.hero.en, [], true)), "font-weight:600");
for (const s of Object.values(INDIC)) hero[s.lang] = face("Hero", await cutIndic(`${s.file}-display.woff2`, wordsIn(used.hero[s.lang], s.re), [...new Set(used.hero[s.lang].replace(s.re, ""))].join("")), "font-weight:700;font-stretch:85%");
hero.en += face("Hero cta", await toWoff2(subset(await source("ClashGrotesk-600.woff2"), used.cta.en, [], true)), "font-weight:600");
for (const s of Object.values(INDIC)) hero[s.lang] += face("Hero cta", await cutIndic(`${s.file}-text-bold.woff2`, wordsIn(used.cta[s.lang], s.re), [...new Set(used.cta[s.lang].replace(s.re, ""))].join("")), "font-weight:600");
for (const s of Object.values(INDIC)) hero["label-" + s.lang] = face("Label " + s.lang, await cutIndic(`${s.file}-text-bold.woff2`, wordsIn(LABEL, s.re), ""), "font-weight:600");
writeFileSync(OUT_HERO, JSON.stringify(hero, null, 1) + "\n");
for (const [k, v] of Object.entries(hero)) console.log("embedded", k, kb(v));
writeFileSync(MANIFEST, JSON.stringify(used, null, 1) + "\n");

/** Minimal shaper: which glyphs a word passes through, and exactly what it draws. */
async function loadShaper() {
  const hb = await import(pathToFileURL(path.join(hbDir, "index.mjs")).href);
  return (ttf) => {
    const blob = new hb.Blob(ttf), face = new hb.Face(blob, 0), font = new hb.Font(face);
    const shape = (w) => { const b = new hb.Buffer(); b.addText(w); b.guessSegmentProperties(); return b; };
    return {
      touched(w) { const ids = new Set(); for (const step of hb.shapeWithTrace(font, shape(w), [], 0, 0)) for (const g of step.t) if (g.g !== undefined) ids.add(g.g); return ids; },
      draw(w) { const b = shape(w); hb.shape(font, b); return JSON.stringify(b.getGlyphInfosAndPositions().map((g) => [font.glyphToPath(g.codepoint), g.xAdvance, g.xOffset, g.yOffset])); },
    };
  };
}
