// Downloads the full Latin web fonts into fonts-src/. scripts/fonts.mjs then trims them for the
// site, so pages don't wait on Fontshare or Google. Clash Grotesk: Indian Type Foundry Free Font License (free for commercial
// use, self-hosting allowed). IBM Plex Mono and Kalam: SIL Open Font License.
//   node scripts/latin-fonts.mjs        (needs the internet; commit the results)
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "fonts-src");
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36" };
const SOURCES = [
  "https://api.fontshare.com/v2/css?f[]=clash-grotesk@400,500,600,700&display=swap",
  "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Kalam:wght@400;700&display=swap",
];
mkdirSync(OUT, { recursive: true });
for (const url of SOURCES) {
  const text = await (await fetch(url, { headers: UA })).text();
  // Keep only Latin blocks (Google labels them /* latin */; Fontshare serves Latin only).
  const blocks = [...text.matchAll(/(\/\*\s*([a-z0-9-]+)\s*\*\/\s*)?@font-face\s*\{[^}]*\}/g)].filter((m) => !m[2] || m[2] === "latin");
  for (const [block] of blocks) {
    const family = /font-family:\s*['"]([^'"]+)['"]/.exec(block)[1];
    const weight = /font-weight:\s*([0-9 ]+)/.exec(block)[1].trim();
    const src = /url\(['"]?([^'")]+\.woff2)['"]?\)/.exec(block)[1];
    const file = `${family.replace(/\s+/g, "")}-${weight.replace(/\s+/g, "-")}.woff2`;
    const buf = Buffer.from(await (await fetch(src.startsWith("//") ? "https:" + src : src, { headers: UA })).arrayBuffer());
    writeFileSync(path.join(OUT, file), buf);
    console.log(file, Math.round(buf.length / 1024) + " KB");
  }
}
