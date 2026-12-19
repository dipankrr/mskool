// Play Store listing images. Run: node brand/play/build.cjs
const fs = require("fs");
const path = require("path");
const sharp = require(path.resolve(__dirname, "../../node_modules/.pnpm/sharp@0.34.5/node_modules/sharp"));
const icon = fs.readFileSync(path.resolve(__dirname, "../app-icon.svg"), "utf8");
const hide = (svg, ids) => svg.replace(new RegExp(`id="(${ids})"`, "g"), 'id="$1" display="none"');
const render = (svg, size) => sharp(Buffer.from(svg), { density: 144 }).resize(size, size).png().toBuffer();

(async () => {
  await sharp(Buffer.from(icon), { density: 144 }).resize(512, 512).png().toFile(path.join(__dirname, "icon-512.png"));

  // Bookie without the icon's square background
  const bookie = await render(hide(icon, "background|doodles"), 340);
  // the icon's doodles alone, in white
  const doodleSvg = icon
    .replace(/id="doodles" opacity="[\d.]+"/, 'id="doodles" opacity="0.13"')
    .replace(/#2F6BFF/gi, "#FFFFFF");
  const only = doodleSvg.slice(0, doodleSvg.indexOf(">") + 1) +
    doodleSvg.slice(doodleSvg.indexOf('<g id="doodles"'), matchEnd(doodleSvg, doodleSvg.indexOf('<g id="doodles"'))) + "</svg>";
  const doodles = await render(only, 600);

  const card = (x, y, w, tilt, dot, glyph, title, sub) => `
    <g transform="translate(${x} ${y}) rotate(${tilt})">
      <rect x="0" y="8" width="${w}" height="76" rx="22" fill="#0B1F66" opacity="0.28" filter="url(#blur)"/>
      <rect width="${w}" height="76" rx="22" fill="#FFFFFF"/>
      <circle cx="40" cy="38" r="22" fill="${dot}"/>
      <text x="40" y="46" font-size="23" font-weight="700" fill="#FFFFFF" text-anchor="middle">${glyph}</text>
      <text x="74" y="34" font-size="21" font-weight="700" fill="#14214A">${title}</text>
      <text x="74" y="58" font-size="16" fill="#66729A">${sub}</text>
    </g>`;

  const back = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#3D7BFF"/><stop offset="0.55" stop-color="#2459E8"/><stop offset="1" stop-color="#14308F"/>
      </linearGradient>
      <radialGradient id="glow"><stop offset="0" stop-color="#FFFFFF"/><stop offset="0.7" stop-color="#E4ECFF"/><stop offset="1" stop-color="#CFDDFF"/></radialGradient>
    </defs>
    <rect width="1024" height="500" fill="url(#g)"/>
  </svg>`);

  const front = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" font-family="Segoe UI, Arial, sans-serif">
    <defs><filter id="blur" x="-30%" y="-50%" width="160%" height="200%"><feGaussianBlur stdDeviation="9"/></filter></defs>
    <text x="68" y="132" font-size="46" font-weight="700" fill="#FFFFFF" opacity="0.92">mSkool</text>
    <text x="64" y="232" font-size="68" font-weight="800" fill="#FFFFFF">Your school,</text>
    <text x="64" y="310" font-size="68" font-weight="800" fill="#FFD54A">in one app.</text>
    <text x="68" y="378" font-size="25" fill="#DCE6FF">For parents, students and teachers</text>
  </svg>`);

  const circle = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500">
    <circle cx="755" cy="250" r="215" fill="#FFFFFF" opacity="0.10"/>
    <circle cx="755" cy="250" r="172" fill="#EEF3FF"/>
  </svg>`);

  const cards = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" font-family="Segoe UI, Arial, sans-serif">
    <defs><filter id="blur" x="-30%" y="-50%" width="160%" height="200%"><feGaussianBlur stdDeviation="9"/></filter></defs>
    ${card(520, 70, 218, -5, "#1FB874", "✓", "Attendance", "Present today")}
    ${card(790, 118, 190, 5, "#FF9F2E", "₹", "Fees", "Receipt ready")}
    ${card(524, 354, 214, 4, "#8B5CF6", "✎", "Homework", "Due tomorrow")}
    ${card(784, 386, 188, -4, "#F0527A", "★", "Results", "Marks are out")}
  </svg>`);

  await sharp(back)
    .composite([
      { input: await sharp(doodles).extract({ left: 0, top: 50, width: 512, height: 500 }).toBuffer(), left: 0, top: 0 },
      { input: await sharp(doodles).extract({ left: 88, top: 50, width: 512, height: 500 }).toBuffer(), left: 512, top: 0 },
      { input: circle, left: 0, top: 0 },
      { input: bookie, left: 585, top: 76 },
      { input: front, left: 0, top: 0 },
      { input: cards, left: 0, top: 0 },
    ])
    .flatten({ background: "#2459E8" }).png().toFile(path.join(__dirname, "feature-graphic-1024x500.png"));
  console.log("done");
})();

// index just past the </g> that closes the group starting at `start`
function matchEnd(s, start) {
  const re = /<g\b|<\/g>/g;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(s))) {
    depth += m[0] === "</g>" ? -1 : 1;
    if (depth === 0) return re.lastIndex;
  }
  throw new Error("unclosed group");
}
