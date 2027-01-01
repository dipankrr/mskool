import type { FamilySlipLook } from "@repo/contracts";
import { FAMILY_APP_HOST } from "../family-app-link";
import { A4, esc, longDate } from "../fee-documents/html";
import { renderThermalFamilySlips } from "./thermal";

/**
 * Family code slips as finished HTML (ADR-100): cut-out slips on an A4, two
 * across, 4 to 12 a sheet, in English or Bangla, in colour or black and white.
 * Then, if asked, a hand-out list to sign, which never shows a code.
 * A receipt roll has its own strip, in thermal.ts.
 *
 * The app's own button names stay in English on a Bangla slip, because that is
 * what the parent will see on the button.
 *
 * Nothing here reads the database.
 */

export type FamilySlip = {
  parentName: string;
  phone: string;
  /** Six digits, or null on a preview, which prints dots. */
  code: string | null;
  children: { name: string; className: string | null; sectionName: string | null; rollNumber: string | null }[];
  /** Already signs in: the slip says how to add the child, not how to join. */
  hasPassword: boolean;
};

export type FamilySlipsInput = {
  school: { name: string; logoDataUri: string | null };
  slips: FamilySlip[];
  /** The last day the codes work, as an ISO date in India. */
  until: string;
  today: string;
  appQrSvg: string;
  look: FamilySlipLook;
};

type Size = {
  /** Everything on the slip scales by this. */
  scale: number;
  /** Children named before "and 2 more": with the features row, and without. */
  named: [number, number];
  /** Too low for a line of its own under the steps. */
  compact: boolean;
};
const SIZES: Record<FamilySlipLook["perSheet"], Size> = {
  4: { scale: 1.38, named: [4, 4], compact: false },
  6: { scale: 1.16, named: [3, 4], compact: false },
  8: { scale: 1, named: [2, 3], compact: false },
  10: { scale: 0.86, named: [1, 2], compact: true },
  12: { scale: 0.78, named: [1, 1], compact: true },
};
const LIST_ROWS = 30;

/** Lucide outlines, 24 a side. */
const ICONS = {
  homework: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  attendance: '<path d="M8 2v4M16 2v4M3 10h18"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="m9 16 2 2 4-4"/>',
  fees: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/>',
  results: '<circle cx="12" cy="8" r="6"/><path d="m15.5 13 1.5 9-5-3-5 3 1.5-9"/>',
};
const HUES: Record<keyof typeof ICONS, string> = { homework: "#2563A8", attendance: "#2F7A47", fees: "#B45309", results: "#7C3AA8" };

const BN_MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];

export const WORDS = {
  en: {
    tag: "Family app",
    phone: "Phone",
    code: "Code",
    roll: (n: string) => `Roll ${n}`,
    more: (n: number) => `and ${n} more`,
    for: (name: string) => `For ${name}`,
    features: { homework: "Homework", attendance: "Attendance", fees: "Fees", results: "Results" },
    shows: {
      homework: "what is given and when it is due",
      attendance: "present or absent, day by day",
      fees: "what is due, and every receipt",
      results: "marks and report cards",
    },
    join: [`Scan, or open <b>${FAMILY_APP_HOST}</b>, and tap <b>Student / Parent</b>`, "Enter the phone number, then the code", "Choose a password"],
    add: ["Open the mskool app and sign in as usual", "Tap <b>Profile</b>, then <b>Add another child</b>", "Enter the code"],
    end: (date: string) => `Works once, till <b>${date}</b>. Keep it private.`,
    date: longDate,
    list: {
      title: "Family codes given out",
      made: (date: string) => `Made on ${date}`,
      note: "This list has no codes on it. Take a signature when a slip is handed over.",
      head: ["Student", "Class", "Parent", "Phone", "Received by (sign)"],
      page: (n: number, of: number) => `Page ${n} of ${of}`,
    },
  },
  bn: {
    tag: "ফ্যামিলি অ্যাপ",
    phone: "ফোন নম্বর",
    code: "কোড",
    roll: (n: string) => `রোল ${n}`,
    more: (n: number) => `আরও ${n} জন`,
    for: (name: string) => `${name}-এর জন্য`,
    features: { homework: "হোমওয়ার্ক", attendance: "হাজিরা", fees: "ফি", results: "রেজাল্ট" },
    shows: {
      homework: "কী দিয়েছে, কবে জমা",
      attendance: "কোন দিন এসেছে, কোন দিন আসেনি",
      fees: "কত বাকি, আর সব রসিদ",
      results: "নম্বর আর রিপোর্ট কার্ড",
    },
    join: [`স্ক্যান করুন, বা <b>${FAMILY_APP_HOST}</b> খুলে <b>Student / Parent</b> টিপুন`, "ফোন নম্বর দিন, তারপর কোড দিন", "নিজের একটা পাসওয়ার্ড দিন"],
    add: ["mskool অ্যাপ খুলে আগের মতোই সাইন ইন করুন", "<b>Profile</b>, তারপর <b>Add another child</b> টিপুন", "কোড দিন"],
    end: (date: string) => `একবারই চলবে, <b>${date}</b> পর্যন্ত। অন্য কাউকে দেবেন না।`,
    date: (iso: string) => {
      const [year, month, day] = iso.slice(0, 10).split("-");
      return `${Number(day)} ${BN_MONTHS[Number(month) - 1]} ${year}`;
    },
    list: {
      title: "ফ্যামিলি কোড দেওয়ার তালিকা",
      made: (date: string) => `তৈরি ${date}`,
      note: "এই তালিকায় কোনো কোড নেই। স্লিপ দেওয়ার সময় সই নিন।",
      head: ["স্টুডেন্ট", "ক্লাস", "অভিভাবক", "ফোন", "পেয়েছেন (সই)"],
      page: (n: number, of: number) => `পেজ ${n}/${of}`,
    },
  },
};
export type Words = (typeof WORDS)["en"];

const CSS = `
@page{size:595pt 842pt;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0}
body{font-family:"Noto Sans","Noto Sans Bengali","Noto Sans Devanagari",Roboto,"Nirmala UI",Arial,sans-serif;color:#111;--main:#111;--soft:#fff;--line:#111}
body.colour{--main:#1F6B3B;--soft:#EDF7F0;--line:#2F7A47}
.page{width:595pt;height:841pt;overflow:hidden}
.page.break{break-after:page;page-break-after:always}
.cut{display:grid;grid-template-columns:297.5pt 297.5pt}
.slip{padding:calc(13pt*var(--k)) 16pt calc(11pt*var(--k));display:flex;flex-direction:column;overflow:hidden;border-right:1pt dashed #9AA3AF;border-bottom:1pt dashed #9AA3AF}
.compact .slip{padding:8pt 16pt 7pt}
.slip:nth-child(2n){border-right:none}
.slip.foot{border-bottom:none}
.sh{display:flex;align-items:center;gap:6pt;flex:none}
.logo{width:calc(20pt*var(--k));height:calc(20pt*var(--k));flex:none;background-size:contain;background-repeat:no-repeat;background-position:center}
.sn{font-size:calc(9.5pt*var(--k));font-weight:800;line-height:1.2;flex:1;min-width:0;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;color:var(--main)}
.compact .sn{-webkit-line-clamp:1}
.tag{font-size:calc(6.5pt*var(--k));font-weight:800;letter-spacing:.5pt;text-transform:uppercase;border:1pt solid var(--line);border-radius:2pt;padding:1.5pt 4pt;flex:none}
.colour .tag{background:var(--line);color:#fff}
.kids{margin-top:calc(6pt*var(--k));flex:none}
.compact .kids{margin-top:3pt}
.kid{display:flex;gap:6pt;align-items:baseline;font-size:calc(9pt*var(--k));line-height:1.35}
.kid b{font-size:calc(11pt*var(--k));font-weight:800;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kid+.kid b{font-size:calc(9pt*var(--k))}
.kid span{color:#333;white-space:nowrap;flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis}
.par{font-size:calc(8.5pt*var(--k));line-height:1.35;color:#333;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.key{margin-top:calc(5pt*var(--k));border:1.5pt solid var(--line);border-radius:3pt;display:flex;flex:none;background:var(--soft)}
.key>div{padding:calc(3pt*var(--k)) 8pt;flex:1}
.key>div+div{border-left:1pt solid var(--line)}
.key small{display:block;font-size:calc(6.5pt*var(--k));line-height:1.3;font-weight:800;letter-spacing:.4pt;text-transform:uppercase;color:#333}
.key b{font-size:calc(14pt*var(--k));font-weight:800;line-height:1.15;white-space:nowrap;font-variant-numeric:tabular-nums}
.key .code b{letter-spacing:2pt;color:var(--main)}
.feats{margin-top:calc(5pt*var(--k));display:flex;justify-content:space-between;gap:4pt;flex:none}
.feats span{display:flex;align-items:center;gap:3pt;font-size:calc(8pt*var(--k));line-height:1.25;font-weight:600;white-space:nowrap}
.feats svg{width:calc(10pt*var(--k));height:calc(10pt*var(--k));fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.feats.tall{flex-direction:column;gap:4pt;margin-top:10pt}
.feats i{font-style:normal;font-weight:400;color:#333;margin-left:2pt}
.how{margin-top:auto;padding-top:calc(5pt*var(--k));display:flex;gap:9pt;align-items:center;flex:none}
.compact .how{padding-top:3pt}
.qr{width:calc(42pt*var(--k));height:calc(42pt*var(--k));flex:none}
.compact .qr{width:38pt;height:38pt}
.qr svg{width:100%;height:100%;display:block}
ol{margin:0;padding:0 0 0 11pt;font-size:calc(8pt*var(--k));line-height:1.35}
.compact ol{font-size:7pt;line-height:1.3}
.end{font-size:calc(7.5pt*var(--k));line-height:1.3;margin-top:calc(3pt*var(--k));color:#333;flex:none}
.compact .end{font-size:6.8pt;margin-top:1pt}
.end b{color:#111}
.list{padding:30pt 34pt}
.list h1{font-size:15pt;line-height:1.3;margin:0;color:var(--main)}
.list .sub{font-size:9pt;color:#333;margin-top:2pt;display:flex;justify-content:space-between}
.list table{width:100%;border-collapse:collapse;margin-top:10pt;font-size:9pt;table-layout:fixed}
.list th{text-align:left;font-size:8pt;padding:4pt 5pt;border-bottom:1.5pt solid var(--line)}
.list td{height:23pt;padding:0 5pt;border-bottom:1pt solid #BBB;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`;

export const spaced = (digits: string, at: number) => `${digits.slice(0, at)} ${digits.slice(at)}`;

export function classOf(child: FamilySlip["children"][number]): string {
  return child.className ? [child.className, child.sectionName].filter(Boolean).join("-") : "";
}

function slipHtml(input: FamilySlipsInput, slip: FamilySlip, foot: boolean): string {
  const { look } = input;
  const words: Words = WORDS[look.language];
  const size = SIZES[look.perSheet];
  const named = slip.children.slice(0, size.named[look.features ? 0 : 1]);
  const more = slip.children.length - named.length;
  // One line for both, so a big family still fits.
  const under = [more > 0 ? words.more(more) : "", slip.parentName ? words.for(esc(slip.parentName)) : ""].filter(Boolean).join(" · ");
  const end = `<div class="end">${words.end(esc(words.date(input.until)))}</div>`;
  const steps = `<ol>${(slip.hasPassword ? words.add : words.join).map((step) => `<li>${step}</li>`).join("")}</ol>`;
  const features = look.features
    ? `<div class="feats${look.perSheet === 4 ? " tall" : ""}">${(Object.keys(ICONS) as (keyof typeof ICONS)[])
        .map((key) => `<span><svg viewBox="0 0 24 24"${look.colour ? ` style="color:${HUES[key]}"` : ""}>${ICONS[key]}</svg>${words.features[key]}${look.perSheet === 4 ? `<i>${words.shows[key]}</i>` : ""}</span>`)
        .join("")}</div>`
    : "";
  return `<div class="slip${foot ? " foot" : ""}"><div class="sh">${
    input.school.logoDataUri ? '<span class="logo"></span>' : ""
  }<span class="sn">${esc(input.school.name)}</span><span class="tag">${words.tag}</span></div><div class="kids">${named
    .map((child) => {
      const place = [classOf(child), child.className && child.rollNumber ? words.roll(child.rollNumber) : ""].filter(Boolean).join(" · ");
      return `<div class="kid"><b>${esc(child.name)}</b><span>${esc(place)}</span></div>`;
    })
    .join("")}</div>${under ? `<div class="par">${under}</div>` : ""}<div class="key"><div><small>${words.phone}</small><b>${esc(
    spaced(slip.phone, 5),
  )}</b></div><div class="code"><small>${words.code}</small><b>${slip.code ? esc(spaced(slip.code, 3)) : "••• •••"}</b></div></div>${features}<div class="how">${
    slip.hasPassword ? "" : `<span class="qr">${input.appQrSvg}</span>`
  }<div>${steps}${size.compact ? end : ""}</div></div>${size.compact ? "" : end}</div>`;
}

function listPages(input: FamilySlipsInput): string[] {
  const words = (WORDS[input.look.language] as Words).list;
  const rows = input.slips;
  const of = Math.ceil(rows.length / LIST_ROWS);
  return Array.from({ length: of }, (_, page) => {
    const body = rows
      .slice(page * LIST_ROWS, (page + 1) * LIST_ROWS)
      .map((slip, index) => {
        const first = slip.children[0]!;
        const name = slip.children.length > 1 ? `${first.name} +${slip.children.length - 1}` : first.name;
        const place = [classOf(first), first.rollNumber].filter(Boolean).join(" · ");
        return `<tr><td>${page * LIST_ROWS + index + 1}</td><td><b>${esc(name)}</b></td><td>${esc(place)}</td><td>${esc(slip.parentName)}</td><td>${esc(
          spaced(slip.phone, 5),
        )}</td><td></td></tr>`;
      })
      .join("");
    const date = WORDS[input.look.language].date(input.today);
    return `<div class="list"><h1>${words.title}</h1><div class="sub"><span>${esc(input.school.name)} · ${esc(words.made(date))}</span><span>${
      of > 1 ? words.page(page + 1, of) : ""
    }</span></div><div class="sub"><span>${words.note}</span></div><table><colgroup><col style="width:5%"><col style="width:25%"><col style="width:17%"><col style="width:19%"><col style="width:14%"><col></colgroup><tr><th></th>${words.head
      .map((head) => `<th>${head}</th>`)
      .join("")}</tr>${body}</table></div>`;
  });
}

export function renderFamilySlips(input: FamilySlipsInput) {
  if (input.look.paper) return renderThermalFamilySlips(input, input.look.paper);
  const { perSheet, language, colour, list } = input.look;
  const size = SIZES[perSheet];
  const sheets: string[] = [];
  for (let start = 0; start < input.slips.length; start += perSheet) {
    const page = input.slips.slice(start, start + perSheet).map((slip, index) => slipHtml(input, slip, index >= perSheet - 2));
    sheets.push(
      `<div class="cut${size.compact ? " compact" : ""}" style="--k:${size.scale};grid-template-rows:repeat(${perSheet / 2},${841 / (perSheet / 2)}pt)">${page.join("")}</div>`,
    );
  }
  const pages = [...sheets, ...(list ? listPages(input) : [])];
  const logo = input.school.logoDataUri ? `.logo{background-image:url("${input.school.logoDataUri}")}` : "";
  const body = pages.map((page, index) => `<div class="page${index < pages.length - 1 ? " break" : ""}">${page}</div>`).join("");
  return {
    html: `<!doctype html><html lang="${language}"><head><meta charset="utf-8"/><title>Family codes</title><style>${CSS}${logo}</style></head><body${
      colour ? ' class="colour"' : ""
    }>${body}</body></html>`,
    ...A4,
    slips: input.slips.length,
    sheets: pages.length,
  };
}
