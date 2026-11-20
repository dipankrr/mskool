import type { AdmitLayout, AdmitPaper, AdmitPiece } from "@repo/contracts";
import { A4, esc, rupees } from "../fee-documents/html";

/**
 * Admit cards and their due notices as finished HTML (ADR-077). Half an A4 sheet
 * each, in black and white: nothing depends on colour, because most school
 * printers are mono lasers. The look is the approved mockup
 * (docs/design/mobile/prototype/print-admit-cards.html, section 5).
 *
 * Nothing here reads the database.
 */

export type AdmitSchool = {
  name: string;
  addressLine: string;
  /** Inline data URI, or null for the lettered circle. */
  logoDataUri: string | null;
  sessionName: string;
};

export type AdmitExam = {
  name: string;
  termName: string | null;
};

export type AdmitCardStudent = {
  studentId: string;
  name: string;
  admissionNumber: string;
  rollNumber: string | null;
  className: string;
  sectionName: string | null;
  parentName: string | null;
  photoDataUri: string | null;
  qrSvg: string | null;
  papers: AdmitPaper[];
  /** The amount due, when this student has dues. */
  due: string | null;
  dueLines: { label: string; amount: string }[];
  /** Pay-by-UPI QR for this student's amount, or null. */
  upiSvg: string | null;
};

export type AdmitRenderInput = {
  school: AdmitSchool;
  exam: AdmitExam;
  pieces: AdmitPiece[];
  students: Map<string, AdmitCardStudent>;
  layout: AdmitLayout;
  timetable: boolean;
  duesAsOf: string;
  today: string;
  /** A school-uploaded UPI QR image, used when there is no UPI ID to draw from. */
  upiImageDataUri: string | null;
  upiPayee: string | null;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const parts = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return { y: y!, m: m!, d: d! };
};
const dayName = (iso: string) => {
  const { y, m, d } = parts(iso);
  return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
};
const shortDate = (iso: string) => `${parts(iso).d} ${MONTHS[parts(iso).m - 1]}`;
const longDay = (iso: string) => `${parts(iso).d} ${MONTHS[parts(iso).m - 1]} ${parts(iso).y}`;

/** "14 – 22 Dec 2026", "28 Nov – 4 Dec 2026", "14 Dec 2026". */
export function dateRange(first: string | null, last: string | null): string {
  if (!first) return "";
  const a = parts(first);
  const b = parts(last ?? first);
  if (first === (last ?? first)) return longDay(first);
  if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (a.y === b.y) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  return `${longDay(first)} – ${longDay(last ?? first)}`;
}

/** "December 2026" for the band when the timetable is off. */
export function monthOf(first: string | null): string {
  if (!first) return "";
  const { y, m } = parts(first);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** "10:00" + 180 minutes prints "10:00 – 1:00": the way a school writes it. */
export function timeRange(start: string, minutes: number): string {
  const [h, m] = start.split(":").map(Number);
  const begin = (h ?? 0) * 60 + (m ?? 0);
  const end = begin + minutes;
  const clock = (total: number) => {
    const hour = Math.floor(total / 60) % 24;
    const twelve = hour % 12 === 0 ? 12 : hour % 12;
    return `${twelve}:${String(total % 60).padStart(2, "0")}`;
  };
  return `${clock(begin)} – ${clock(end)}`;
}

/** "14000.00" prints "₹14,000"; paise only when there are any. */
function money(amount: string): string {
  const full = rupees(amount);
  return full.endsWith(".00") ? full.slice(0, -3) : full;
}

const lettersOf = (name: string) =>
  name
    .split(/\s+/)
    .filter((word) => /^[\p{L}]/u.test(word))
    .slice(0, 3)
    .map((word) => word[0]!.toUpperCase())
    .join("");

const CSS = `
@page{size:595pt 842pt;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0}
body{font-family:"Noto Sans","Noto Sans Bengali","Noto Sans Devanagari",Roboto,Arial,sans-serif;color:#111}
.page{width:595pt;height:841pt;display:flex;flex-direction:column;overflow:hidden}
.page.break{break-after:page;page-break-after:always}
.half{height:420.5pt;padding:15pt 23pt 11pt;display:flex;flex-direction:column;position:relative;overflow:hidden}
.half+.half{border-top:1pt dashed #9AA3AF}
.half+.half:before{content:"\\2702";position:absolute;top:-8pt;left:16pt;background:#fff;padding:0 4pt;font-size:10pt;color:#9AA3AF}
.blank{height:420.5pt}
.ach{display:flex;align-items:center;gap:11pt}
.logo{width:40pt;height:40pt;border-radius:50%;border:1.5pt solid #111;display:flex;align-items:center;justify-content:center;font-size:12pt;font-weight:800;flex:none;background-size:cover;background-position:center}
.logo.img{border:none;border-radius:0;background-size:contain;background-repeat:no-repeat}
.sn{font-size:17pt;font-weight:800;letter-spacing:.4pt;text-transform:uppercase;line-height:1.1}
.sa{font-size:9.5pt;color:#444;margin-top:2pt}
.ses{margin-left:auto;text-align:right;font-size:9.5pt;color:#333;line-height:1.35;flex:none}
.ses b{display:block;font-size:11.5pt;color:#111}
.band{margin-top:8pt;background:#111;color:#fff;display:flex;align-items:center;gap:11pt;padding:6pt 7pt 6pt 6pt}
.band .ad{background:#fff;color:#111;font-size:9.5pt;font-weight:800;letter-spacing:2.2pt;padding:3pt 7pt 3pt 9pt;flex:none}
.band .xn{font-size:17.5pt;font-weight:800;letter-spacing:.6pt;text-transform:uppercase;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.band .xd{font-size:10pt;font-weight:700;letter-spacing:.5pt;text-transform:uppercase;white-space:nowrap;flex:none}
.acst{display:flex;gap:12pt;margin-top:9pt;align-items:stretch}
.photo{width:66pt;height:80pt;border:1pt solid #111;flex:none;background-size:cover;background-position:center;display:flex;align-items:center;justify-content:center;font-size:8pt;color:#777}
.who{flex:1;min-width:0}
.nm{font-size:18pt;font-weight:800;letter-spacing:.3pt;text-transform:uppercase;line-height:1.1}
.cl{font-size:12pt;font-weight:700;margin-top:3pt}
.kv{display:grid;grid-template-columns:auto 1fr;gap:1pt 9pt;font-size:10pt;margin-top:5pt}
.kv.wide{grid-template-columns:auto 1fr auto 1fr}
.kv span{color:#555}
.kv b{font-weight:700}
.roll{width:75pt;border:2pt solid #111;display:flex;flex-direction:column;align-items:center;justify-content:center;flex:none}
.roll small{font-size:8.5pt;font-weight:800;letter-spacing:1.3pt}
.roll b{font-size:34pt;font-weight:800;line-height:1;margin-top:2pt}
.roll b.long{font-size:20pt}
.duebox{margin-top:6pt;border:1.5pt solid #111;border-left-width:5pt;padding:5pt 9pt;font-size:10.5pt;display:flex;align-items:center;gap:9pt}
.duebox b{font-weight:800;font-size:12.5pt;white-space:nowrap}
table.tt{width:100%;border-collapse:collapse;margin-top:9pt;font-size:10pt}
table.tt th{text-align:left;font-weight:800;padding:3pt 6pt;border-bottom:1.5pt solid #111;border-top:1.5pt solid #111;font-size:8.5pt;text-transform:uppercase;letter-spacing:.6pt}
table.tt td{padding:2.5pt 6pt;border-bottom:1pt solid #BBB;white-space:nowrap}
table.tt td.sg{width:82pt;border-left:1pt solid #BBB}
table.tt td b{font-weight:700}
table.tt.dense td{padding:1.5pt 6pt;font-size:9pt}
.nott{margin-top:8pt;font-size:10pt;border:1pt dashed #777;padding:5pt 8pt}
.subs{margin-top:6pt;display:grid;grid-template-columns:repeat(3,1fr);gap:6pt}
.subs div{border:1pt solid #111;height:39pt;padding:3pt 6pt;font-size:10pt;font-weight:700;display:flex;flex-direction:column;justify-content:space-between}
.subs div span{font-size:8pt;font-weight:500;color:#666}
.inst{margin:7pt 0 0;font-size:9pt;color:#333;line-height:1.4;columns:2;column-gap:16pt;padding-left:12pt}
.inst li{break-inside:avoid}
.sig{margin-top:auto;display:flex;align-items:flex-end;justify-content:space-between;padding-top:6pt;font-size:9.5pt}
.sig>div{width:135pt;text-align:center;border-top:1pt solid #111;padding-top:2pt}
.sig .qrw{width:auto;border:none;display:flex;align-items:center;gap:6pt;font-size:8pt;color:#555;text-align:left;line-height:1.3}
.qr{width:36pt;height:36pt;flex:none}
.qr svg{width:100%;height:100%;display:block}
.nhead{display:flex;align-items:center;gap:11pt;padding-bottom:7pt;border-bottom:1.5pt solid #111}
.nhead .tag{margin-left:auto;text-align:right;flex:none}
.nhead .tag b{display:block;font-size:13pt;font-weight:800;letter-spacing:1.7pt;padding:3pt 9pt;border:1.5pt solid #111;border-radius:3pt}
.nhead .tag span{display:block;font-size:9.5pt;margin-top:3pt;color:#333}
.nbody{font-size:10.5pt;line-height:1.5;margin-top:8pt}
.held{margin-top:7pt;border:1.5pt solid #111;padding:5pt 9pt;font-size:10.5pt;font-weight:700}
.nrow{display:flex;gap:16pt;margin-top:9pt;align-items:flex-start}
table.dl{flex:1;border-collapse:collapse;font-size:10.5pt}
table.dl td{padding:4pt 7pt;border-bottom:1pt solid #ccc}
table.dl td:last-child{text-align:right;white-space:nowrap}
table.dl tr.tot td{border-top:1.5pt solid #111;border-bottom:none;font-weight:800;font-size:12.5pt}
.upi{width:100pt;text-align:center;font-size:9pt;color:#333;flex:none}
.upi .code{width:80pt;height:80pt;margin:0 auto 4pt;background-size:contain;background-repeat:no-repeat;background-position:center}
.upi .code svg{width:100%;height:100%;display:block}
.nfoot{margin-top:9pt;font-size:10pt;color:#444}
`;

const INSTRUCTIONS = [
  "Reach 20 minutes before each paper.",
  "Bring this card to every paper.",
  "No phones or calculators in the hall.",
  "Write only your roll number on the answer sheet.",
];

function header(school: AdmitSchool, exam: AdmitExam): string {
  const logo = school.logoDataUri
    ? `<span class="logo img" style="background-image:url('${school.logoDataUri}')"></span>`
    : `<span class="logo">${esc(lettersOf(school.name))}</span>`;
  return `<div class="ach">${logo}<span><div class="sn">${esc(school.name)}</div>${
    school.addressLine ? `<div class="sa">${esc(school.addressLine)}</div>` : ""
  }</span><span class="ses"><b>Session ${esc(school.sessionName)}</b>${esc(exam.termName ?? "")}</span></div>`;
}

function card(input: AdmitRenderInput, student: AdmitCardStudent, withAmount: boolean): string {
  const papers = student.papers;
  const first = papers[0]?.examDate ?? null;
  const last = papers[papers.length - 1]?.examDate ?? null;
  const when = input.timetable ? dateRange(first, last) : monthOf(first);
  const place = [student.className, student.sectionName ? `Section ${student.sectionName}` : null]
    .filter(Boolean)
    .join(" · ");
  const roll = student.rollNumber ?? "—";
  const kv = withAmount && student.due
    ? `<div class="kv wide"><span>Adm. no.</span><b>${esc(student.admissionNumber)}</b>${
        student.parentName ? `<span>Parent</span><b>${esc(student.parentName)}</b>` : ""
      }</div><div class="duebox"><b>Fees due ${money(student.due)}</b><span>as on ${esc(
        shortDate(input.duesAsOf),
      )}. Please clear it at the office.</span></div>`
    : `<div class="kv"><span>Adm. no.</span><b>${esc(student.admissionNumber)}</b>${
        student.parentName ? `<span>Parent</span><b>${esc(student.parentName)}</b>` : ""
      }</div>`;

  const dense = papers.length > 7 ? " dense" : "";
  const timetable = input.timetable
    ? `<table class="tt${dense}"><tr><th>Date</th><th>Day</th><th>Subject</th><th>Time</th><th>Room</th><th>Invigilator</th></tr>${papers
        .map(
          (p) =>
            `<tr><td>${esc(shortDate(p.examDate))}</td><td>${dayName(p.examDate)}</td><td><b>${esc(
              p.subjectName,
            )}</b></td><td>${esc(timeRange(p.startTime, p.durationMinutes))}</td><td>${esc(
              p.venue ?? "",
            )}</td><td class="sg"></td></tr>`,
        )
        .join("")}</table>`
    : `<div class="nott"><b>Dates and times</b> will be announced by the school. Each invigilator signs the box for their paper.</div>${
        papers.length
          ? `<div class="subs">${papers
              .slice(0, 9)
              .map((p) => `<div>${esc(p.subjectName)}<span>Invigilator</span></div>`)
              .join("")}</div>`
          : ""
      }`;

  const photo = student.photoDataUri
    ? `<div class="photo" style="background-image:url('${student.photoDataUri}')"></div>`
    : `<div class="photo">Photo</div>`;

  return `${header(input.school, input.exam)}
<div class="band"><span class="ad">ADMIT CARD</span><span class="xn">${esc(input.exam.name)}</span><span class="xd">${esc(when)}</span></div>
<div class="acst">${photo}<div class="who"><div class="nm">${esc(student.name)}</div><div class="cl">${esc(place)}</div>${kv}</div><div class="roll"><small>ROLL NO.</small><b${roll.length > 3 ? ' class="long"' : ""}>${esc(roll)}</b></div></div>
${timetable}
<ol class="inst">${INSTRUCTIONS.map((line) => `<li>${esc(line)}</li>`).join("")}</ol>
<div class="sig"><div>Class teacher</div>${
    student.qrSvg ? `<div class="qrw"><span class="qr">${student.qrSvg}</span>Staff can scan<br>to check the card</div>` : ""
  }<div>Principal</div></div>`;
}

function notice(input: AdmitRenderInput, student: AdmitCardStudent, held: boolean): string {
  const logo = input.school.logoDataUri
    ? `<span class="logo img" style="background-image:url('${input.school.logoDataUri}')"></span>`
    : `<span class="logo">${esc(lettersOf(input.school.name))}</span>`;
  const first = student.papers[0]?.examDate ?? null;
  const place = [student.className, student.sectionName].filter(Boolean).join(" ");
  const lines = student.dueLines
    .map((line) => `<tr><td>${esc(line.label)}</td><td>${money(line.amount)}</td></tr>`)
    .join("");
  const total = student.due ?? "0.00";
  const pay =
    student.upiSvg || input.upiImageDataUri
      ? `<div class="upi">${
          student.upiSvg
            ? `<div class="code">${student.upiSvg}</div>`
            : `<div class="code" style="background-image:url('${input.upiImageDataUri}')"></div>`
        }Scan to pay ${money(total)}${input.upiPayee ? `<br>${esc(input.upiPayee)}` : ""}</div>`
      : "";
  return `<div class="nhead">${logo}<span><div class="sn">${esc(input.school.name)}</div>${
    input.school.addressLine ? `<div class="sa">${esc(input.school.addressLine)}</div>` : ""
  }</span><span class="tag"><b>DUE NOTICE</b><span>Issued ${esc(longDay(input.today))}</span></span></div>
<div class="nbody">To the parent of <b>${esc(student.name)}</b>, ${esc(place)}${
    student.rollNumber ? `, Roll ${esc(student.rollNumber)}` : ""
  } (Adm. ${esc(student.admissionNumber)})<br>The following fees are due before the <b>${esc(
    input.exam.name,
  )}</b>${first ? `, which starts on <b>${esc(longDay(first))}</b>` : ""}. Please pay at the school office${
    pay ? " or by UPI" : ""
  }.</div>
${held ? `<div class="held">The admit card is held at the school office until these fees are paid.</div>` : ""}
<div class="nrow"><table class="dl">${lines}<tr class="tot"><td>Total due</td><td>${money(total)}</td></tr></table>${pay}</div>
<div class="nfoot">Already paid? Please ignore this notice. For questions about the amount, call the accounts office.</div>
<div class="sig"><div>Accounts office</div><div>Principal</div></div>`;
}

const half = (body: string) => `<div class="half">${body}</div>`;

/** Lays the pieces out on A4 sheets: halves pair up in "two", a card + notice is a sheet of its own. */
export function renderAdmitCards(input: AdmitRenderInput): { html: string; width: number; height: number } {
  const sheets: string[] = [];
  let pending: string | null = null;
  const flush = () => {
    if (pending !== null) {
      sheets.push(pending + `<div class="blank"></div>`);
      pending = null;
    }
  };
  const addHalf = (body: string) => {
    if (input.layout === "one") {
      sheets.push(half(body) + `<div class="blank"></div>`);
      return;
    }
    if (pending === null) pending = half(body);
    else {
      sheets.push(pending + half(body));
      pending = null;
    }
  };

  let lastKind: string | null = null;
  for (const piece of input.pieces) {
    const student = input.students.get(piece.studentId);
    if (!student) continue;
    // Cards, card-and-notice sheets and notices are separate stacks: never share a sheet across them.
    const group = piece.kind === "card_amount" ? "card" : piece.kind;
    if (lastKind !== null && group !== lastKind) flush();
    lastKind = group;
    if (piece.kind === "card_notice") {
      sheets.push(half(card(input, student, false)) + half(notice(input, student, false)));
    } else if (piece.kind === "notice") {
      addHalf(notice(input, student, true));
    } else {
      addHalf(card(input, student, piece.kind === "card_amount"));
    }
  }
  flush();

  const body = sheets
    .map((sheet, index) => `<div class="page${index < sheets.length - 1 ? " break" : ""}">${sheet}</div>`)
    .join("");
  return {
    html: `<!doctype html><html><head><meta charset="utf-8"/><title>Admit cards</title><style>${CSS}</style></head><body>${body}</body></html>`,
    ...A4,
  };
}
