// Store screenshots (1080x1920) from the emulator captures in raw/.
// Run: node brand/play/screenshots.cjs   (needs Microsoft Edge)
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { pathToFileURL } = require("url");
const sharp = require(path.resolve(__dirname, "../../node_modules/.pnpm/sharp@0.34.5/node_modules/sharp"));
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const root = path.resolve(__dirname, "../..");
const url = (p) => pathToFileURL(p).href;
const font = (f) => url(path.join(root, "apps/mobile/assets/fonts", f));
const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "shots-"));

// the raw capture, minus the emulator's own status-bar icon
async function clean(name) {
  const src = path.join(__dirname, "raw", `${name}.png`);
  if (name.startsWith("parent-")) {
    const cut = await sharp(src).extract({ left: 30, top: 30, width: 1020, height: 2220 }).png().toBuffer();
    return `data:image/png;base64,${cut.toString("base64")}`;
  }
  const patch = await sharp(src).extract({ left: 132, top: 100, width: 60, height: 60 }).toBuffer();
  const out = await sharp(src).composite([{ input: patch, left: 132, top: 40 }]).png().toBuffer();
  return `data:image/png;base64,${out.toString("base64")}`;
}

const PHONE = 760; // screen width inside the frame
const k = PHONE / 1080;
// a piece of the capture, lifted off the phone and enlarged
const lift = (img, [x, y, w, h], width, style, natural = 1080) => {
  const s = width / w;
  return `<div class="lift" style="width:${width}px;height:${h * s}px;${style}">
    <img src="${img}" style="width:${natural * s}px;left:${-x * s}px;top:${-y * s}px"></div>`;
};
const chip = (colour, glyph, title, sub, style) => `<div class="chip" style="${style}">
  <i style="background:${colour}">${glyph}</i><div><b>${title}</b><span>${sub}</span></div></div>`;

const shots = [
  {
    name: "welcome", file: "screenshot-1-welcome", phoneScale: 0.885, bg: "linear-gradient(160deg,#4C86FF 0%,#2459E8 50%,#12297F 100%)",
    title: "One app for", accent: "the whole school", accentColour: "#FFD54A", sub: "For school staff, students and parents",
    extra: () =>
      chip("#FF7A59", "♥", "For parents", "Homework, results, fees", "left:12px;top:1030px;transform:rotate(-6deg) scale(.85);transform-origin:left center") +
      chip("#1FB874", "✓", "For staff", "Attendance, marks, fees", "right:14px;top:1385px;transform:rotate(5deg) scale(.85);transform-origin:right center"),
  },
  {
    name: "home", file: "screenshot-2-home", bg: "linear-gradient(160deg,#9B6CFF 0%,#6536D9 52%,#2C1473 100%)",
    title: "Your day,", accent: "at a glance", accentColour: "#FFD0F0", sub: "What needs doing, the moment you open it",
    // cover the profile photo with an initial
    onScreen: `<div class="avatar" style="left:${912 * k}px;top:${167 * k}px;width:${108 * k}px;height:${108 * k}px">D</div>`,
    extra: (img) => lift(img, [42, 1212, 996, 614], 940, "left:70px;top:1120px;transform:rotate(-2.5deg)"),
  },
  {
    name: "attendance", file: "screenshot-3-attendance", bg: "linear-gradient(160deg,#25C487 0%,#0F8A5B 52%,#063F2C 100%)",
    title: "Attendance", accent: "in seconds", accentColour: "#FFE27A", sub: "Mark the whole class with a few taps",
    extra: (img) =>
      lift(img, [53, 493, 975, 178], 1000, "left:40px;top:760px;transform:rotate(-2deg)") +
      chip("#E5484D", "!", "3 absent today", "See who, instantly", "right:30px;top:1710px;transform:rotate(4deg)"),
  },
  {
    name: "parent-home", file: "screenshot-4-parent-home", natural: [1020, 2220],
    bg: "linear-gradient(160deg,#FF9A6B 0%,#EE4F7C 52%,#7C1B55 100%)",
    title: "Your child's day,", accent: "made simple", accentColour: "#FFE58A", sub: "Homework, tests and what to pack",
    extra: (img) => lift(img, [30, 606, 960, 390], 960, "left:60px;top:960px;transform:rotate(-2.5deg)", 1020),
  },
  {
    name: "parent-homework", file: "screenshot-5-parent-homework", natural: [1020, 2220],
    bg: "linear-gradient(160deg,#34C7B5 0%,#12879A 52%,#08394F 100%)",
    title: "Never miss", accent: "homework", accentColour: "#FFE58A", sub: "See what's due and what's done",
    extra: (img) => lift(img, [18, 945, 984, 835], 930, "left:75px;top:1130px;transform:rotate(2.5deg)", 1020),
  },
  {
    name: "features", file: "screenshot-6-for-schools", features: true,
    bg: "linear-gradient(160deg,#2B3A8F 0%,#16205C 52%,#080C2B 100%)",
    title: "Run your", accent: "whole school", accentColour: "#FFD54A", sub: "Everything your office needs, in one app",
  },
];

// the school-admin page: what the product does, no phone
function featureGrid() {
  const icon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const tiles = [
    ["#FF8A3D", "Fees", "Collect fees, print receipts", '<path d="M7 5h10M7 9h10M15 5c0 5-4 7-8 7l7 8"/>'],
    ["#1FB874", "Attendance", "Mark a class in seconds", '<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4M16 3v4M8.5 14l2.5 2.5 4.5-5"/>'],
    ["#8B5CF6", "Exams", "Marks and report cards", '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'],
    ["#2F6BFF", "Admissions", "Add one student or many", '<circle cx="9" cy="8" r="4"/><path d="M2.5 20c.8-4 3.4-6 6.500-6s5.700 2 6.500 6M18 8v6M15 11h6"/>'],
    ["#F0527A", "Homework", "Set work and quizzes", '<path d="M12 6c-2-1.500-5-2-8-1v14c3-1 6-.5 8 1 2-1.500 5-2 8-1V5c-3-1-6-.5-8 1zM12 6v14"/>'],
    ["#0EA5B7", "Staff", "Roles for every person", '<circle cx="8" cy="9" r="3.500"/><circle cx="17" cy="10" r="2.500"/><path d="M2 20c.7-3.500 3-5.500 6-5.500s5.300 2 6 5.500M16 15c3 0 5 1.700 5.500 4.500"/>'],
    ["#E5A50A", "Printing", "ID cards and admit cards", '<path d="M7 9V3h10v6M7 18H4v-8h16v8h-3M7 15h10v6H7z"/>'],
    ["#6366F1", "Branches", "All your campuses together", '<path d="M3 21h18M5 21V8l7-5 7 5v13M10 21v-5h4v5M9 11h.01M15 11h.01"/>'],
  ];
  return `<div class="grid">${tiles.map(([c, t, d, p]) =>
    `<div class="tile"><i style="background:${c}">${icon(p)}</i><b>${t}</b><span>${d}</span></div>`).join("")}</div>
    <div class="foot">For schools · mskool.in</div>`;
}

(async () => {
  for (const s of shots) {
    const img = s.features ? "" : await clean(s.name);
    const [nw, nh] = s.natural || [1080, 2400];
    const screenH = (PHONE * nh) / nw;
    const html = `<!doctype html><meta charset="utf-8"><style>
    @font-face{font-family:Clash;font-weight:700;src:url(${font("ClashGrotesk-Bold.ttf")})}
    @font-face{font-family:Clash;font-weight:500;src:url(${font("ClashGrotesk-Medium.ttf")})}
    @font-face{font-family:Caveat;font-weight:700;src:url(${font("Caveat-Bold.ttf")})}
    *{margin:0;padding:0;box-sizing:border-box}
    body{width:1080px;height:1920px;overflow:hidden;position:relative;background:${s.bg};font-family:Clash,sans-serif}
    .glow{position:absolute;border-radius:50%;filter:blur(90px);background:#fff}
    h1{position:absolute;top:104px;width:100%;text-align:center;color:#fff;font-size:104px;line-height:1;letter-spacing:-2px}
    h1 em{display:block;font-family:Caveat;font-style:normal;font-size:150px;line-height:1.02;letter-spacing:0;color:${s.accentColour}}
    p{position:absolute;top:384px;width:100%;text-align:center;color:#ffffffd0;font-size:38px;font-weight:500}
    .phone{position:absolute;left:${(1080 - PHONE - 36) / 2}px;top:500px;width:${PHONE + 36}px;padding:18px;border-radius:104px;
      background:linear-gradient(145deg,#4a4d57,#0c0d11 30%,#0c0d11 70%,#34363f);
      box-shadow:0 70px 120px -20px #00000080,0 0 0 3px #ffffff2e inset}
    .screen{position:relative;width:${PHONE}px;height:${screenH}px;border-radius:88px;overflow:hidden}
    .screen>img{width:100%;display:block}
    .cam{position:absolute;left:50%;top:22px;width:34px;height:34px;margin-left:-17px;border-radius:50%;background:#0c0d11}
    .avatar{position:absolute;border-radius:50%;background:linear-gradient(135deg,#8B5CF6,#5B30C9);color:#fff;
      display:flex;align-items:center;justify-content:center;font-size:36px;font-weight:700}
    .lift{position:absolute;overflow:hidden;border-radius:48px;box-shadow:0 50px 90px -15px #00000075,0 0 0 6px #ffffffcc}
    .lift img{position:absolute}
    .chip{position:absolute;display:flex;align-items:center;gap:22px;background:#fff;padding:24px 38px 24px 24px;border-radius:40px;
      box-shadow:0 40px 70px -15px #00000070}
    .chip i{width:82px;height:82px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;
      font-style:normal;font-size:42px;font-family:Segoe UI Symbol,sans-serif;font-weight:700}
    .chip b{display:block;font-size:38px;color:#14214A}.chip span{font-size:28px;color:#66729A;font-weight:500}
    .grid{position:absolute;left:60px;right:60px;top:490px;display:grid;grid-template-columns:1fr 1fr;gap:28px}
    .tile{height:272px;background:#fff;border-radius:48px;padding:30px 36px;box-shadow:0 36px 60px -20px #000000a0}
    .tile i{display:flex;width:104px;height:104px;border-radius:32px;align-items:center;justify-content:center}
    .tile svg{width:60px;height:60px}
    .tile b{display:block;margin-top:24px;font-size:46px;color:#14214A;letter-spacing:-.5px}
    .tile span{display:block;margin-top:4px;font-size:28px;font-weight:500;color:#66729A;white-space:nowrap}
    .foot{position:absolute;left:50%;bottom:60px;transform:translateX(-50%);white-space:nowrap;background:#FFD54A;color:#14214A;
      font-size:38px;font-weight:700;padding:24px 56px;border-radius:99px}
    </style><body>
    <div class="glow" style="width:620px;height:620px;left:-280px;top:420px;opacity:.20"></div>
    <div class="glow" style="width:560px;height:560px;right:-260px;top:-180px;opacity:.22"></div>
    <h1>${s.title}<em>${s.accent}</em></h1><p>${s.sub}</p>
    ${s.features ? featureGrid() : `<div class="phone" style="${s.natural ? "border-radius:76px;" : ""}transform:scale(${s.phoneScale || 1});transform-origin:top center"><div class="screen" style="${s.natural ? "border-radius:58px" : ""}"><img src="${img}">${s.onScreen || ""}${s.natural ? "" : '<div class="cam"></div>'}</div></div>
    ${s.extra(img)}`}</body>`;
    const page = path.join(tmp, `${s.name}.html`);
    fs.writeFileSync(page, html);
    execFileSync(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
      "--force-device-scale-factor=1", "--window-size=1080,1920", "--virtual-time-budget=5000",
      `--user-data-dir=${path.join(tmp, `profile-${s.name}`)}`,
      `--screenshot=${path.join(__dirname, `${s.file}.png`)}`, url(page)], { stdio: "ignore", timeout: 60000 });
  }
  console.log("done");
})();
