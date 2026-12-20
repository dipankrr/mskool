/**
 * A PAPER ATTENDANCE REGISTER, READ BY THE SCHOOL'S OWN CHATBOT (ADR-087,
 * release 2). Plain TypeScript with no imports. No AI runs inside mskool: we
 * write a question for one section's month, the office sends it with the
 * photo to their own chatbot, and pastes the reply back. This file reads that
 * reply, matches its lines to the section's students, and checks it against
 * the calendar and the register's own totals before anything is saved.
 */

/** The marks a register uses, as we ask for them. */
export type RegisterCode = "P" | "A" | "L" | "H" | "O";
export type RegisterStatus = "present" | "absent" | "late" | "half_day" | "on_leave";

export const CODE_STATUS: Record<RegisterCode, RegisterStatus> = {
  P: "present",
  A: "absent",
  L: "late",
  H: "half_day",
  O: "on_leave",
};
export const STATUS_CODE: Record<RegisterStatus, RegisterCode> = {
  present: "P",
  absent: "A",
  late: "L",
  half_day: "H",
  on_leave: "O",
};

export const REGISTER_MARKER = "MSKOOL-REGISTER";

export type RegisterQuestionInput = {
  schoolName: string;
  /** "Class 6 A". */
  sectionLabel: string;
  /** "YYYY-MM". */
  month: string;
  /** "December 2026". */
  monthName: string;
  /** Days the register should have marks on (school days), by day of month. */
  schoolDays: number[];
  /** The section's students, in roll order, to help read the names. */
  students: { roll: string | null; name: string }[];
};

export function registerQuestion(q: RegisterQuestionInput): string {
  const days = q.schoolDays.join(", ");
  const list = q.students.map((s) => `${s.roll ?? "-"}. ${s.name}`).join("\n");
  const dayCols = Array.from({ length: daysIn(q.month) }, (_, i) => String(i + 1)).join("|");
  return [
    `I'm moving our school's paper attendance register into mskool, our school app, for ${q.schoolName}.`,
    `The photo I'm sending is the register page for ${q.sectionLabel}, ${q.monthName}. Please read every student's mark for every day.`,
    `If the photo isn't attached to this message, reply only "Please send the register photo." and wait for it.`,
    ``,
    `Rules:`,
    `1. Never guess. If a mark is unclear, write ? for it. If a total is unclear, write ? for it.`,
    `2. Write each mark as one letter: P present (also a tick, dot or "P"), A absent (also a cross, "Ab" or "A"), L late, H half day, O on leave (also "Lv", "CL", "ML").`,
    `3. Leave a day empty if the page has nothing written for it, or marks it as a holiday or Sunday.`,
    `4. Copy names and roll numbers as the page shows them. Skip crossed-out students.`,
    `5. "total" is the number of days present the page writes at the end of the row. Leave it empty if the page has none. Don't add it up yourself.`,
    `6. Don't use the | character inside a value.`,
    ``,
    `We expect marks on these days: ${days || "none"}. The students we have on record, to help you read the names (the page may differ, write what the page says):`,
    list || "(none yet)",
    ``,
    `Answer in two parts:`,
    `A. A short list of anything you couldn't read, like "Roll 7, day 12: unclear". Say I can reply with fixes.`,
    `B. At the very end, ONE code block with nothing else in it:`,
    "```",
    `${REGISTER_MARKER}|${q.sectionLabel}|${q.month}|<number of students on the page>`,
    `roll|name|${dayCols}|total`,
    `<one line per student, values in that order, split by |>`,
    "```",
    `If I reply with fixes, send the whole code block again.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Reading the reply
// ---------------------------------------------------------------------------

export type RegisterCell = { code: RegisterCode | null; unsure: boolean };

export type ParsedRegisterRow = {
  /** Its place in the reply, from 1. */
  line: number;
  roll: string | null;
  name: string;
  /** By day of month. A day with nothing written is absent from the map. */
  cells: Map<number, RegisterCell>;
  total: number | null;
  totalUnsure: boolean;
};

export type ParsedRegister = {
  /** False when no marker line was found and a plain table was read. */
  marked: boolean;
  sectionLabel: string | null;
  month: string | null;
  /** How many students the chatbot said the page has. */
  count: number | null;
  rows: ParsedRegisterRow[];
};

function cellsOf(line: string): string[] {
  let l = line.trim();
  if (l.startsWith("|")) l = l.slice(1);
  if (l.endsWith("|")) l = l.slice(0, -1);
  return l.split("|").map((c) => c.trim());
}

/** One mark as written: our letters, and the usual ways a register writes them. */
export function readMark(raw: string): RegisterCell | null {
  const v = raw.trim().replace(/\.$/, "");
  if (!v || v === "-" || v === "—" || v === "–") return null;
  if (v.includes("?")) {
    const rest = v.replace(/\?/g, "");
    const guess = rest ? readMark(rest) : null;
    return { code: guess?.code ?? null, unsure: true };
  }
  const u = v.toUpperCase();
  if (u === "P" || u === "✓" || u === "✔" || u === "•" || u === "·" || u === "PR") return { code: "P", unsure: false };
  if (u === "A" || u === "AB" || u === "X" || u === "✗" || u === "✘") return { code: "A", unsure: false };
  if (u === "L" || u === "LT" || u === "LATE") return { code: "L", unsure: false };
  if (u === "H" || u === "HD" || u === "½" || u === "1/2") return { code: "H", unsure: false };
  if (u === "O" || u === "LV" || u === "CL" || u === "ML" || u === "LEAVE") return { code: "O", unsure: false };
  return { code: null, unsure: true };
}

/**
 * The chatbot's reply as rows. Reads the code block after our marker line,
 * or, failing that, the first table with a name column and numbered days.
 */
export function parseRegisterAnswer(text: string): ParsedRegister | null {
  const lines = text.replace(/\r/g, "").split("\n");
  const at = lines.findIndex((l) => l.trim().replace(/^\|/, "").toUpperCase().startsWith(REGISTER_MARKER));
  let marked = false;
  let sectionLabel: string | null = null;
  let month: string | null = null;
  let count: number | null = null;
  let i = 0;
  if (at >= 0) {
    marked = true;
    const m = cellsOf(lines[at]!);
    sectionLabel = m[1] || null;
    month = m[2] && /^\d{4}-\d{2}$/.test(m[2]) ? m[2] : null;
    count = m[3] && /^\d+$/.test(m[3]) ? Number(m[3]) : null;
    i = at + 1;
  }

  // The header: a name column and day numbers.
  let cols: ("roll" | "name" | "total" | number | null)[] | null = null;
  for (; i < lines.length; i += 1) {
    const raw = lines[i]!.trim();
    if (!raw.includes("|")) continue;
    const head = cellsOf(raw).map((c) => {
      const k = c.toLowerCase().replace(/[.:]/g, "").trim();
      if (["roll", "roll no", "rollno", "r no", "no", "sr", "sr no", "#"].includes(k)) return "roll" as const;
      if (["name", "student", "student name", "name of student"].includes(k)) return "name" as const;
      if (["total", "present", "days present", "tot", "p total", "total present"].includes(k)) return "total" as const;
      return /^\d{1,2}$/.test(k) && Number(k) >= 1 && Number(k) <= 31 ? Number(k) : null;
    });
    if (head.includes("name") && head.some((h) => typeof h === "number")) {
      cols = head;
      i += 1;
      break;
    }
  }
  if (!cols) return null;

  const rows: ParsedRegisterRow[] = [];
  for (; i < lines.length; i += 1) {
    const raw = lines[i]!.trim();
    if (raw.startsWith("```")) {
      if (rows.length) break;
      continue;
    }
    if (!raw) {
      if (!marked && rows.length) break;
      continue;
    }
    if (/^\|?\s*:?-{2,}/.test(raw)) continue;
    if (!raw.includes("|")) {
      if (rows.length) break;
      continue;
    }
    const cells = cellsOf(raw);
    let roll: string | null = null;
    let name = "";
    let total: number | null = null;
    let totalUnsure = false;
    const marks = new Map<number, RegisterCell>();
    cols.forEach((col, c) => {
      const v = cells[c] ?? "";
      if (col === "roll") roll = v.replace(/\.$/, "") || null;
      else if (col === "name") name = v;
      else if (col === "total") {
        if (v.includes("?")) totalUnsure = true;
        const n = v.replace(/\?/g, "");
        total = /^\d{1,2}$/.test(n) ? Number(n) : null;
      } else if (typeof col === "number") {
        const mark = readMark(v);
        if (mark) marks.set(col, mark);
      }
    });
    if (!name.trim() && marks.size === 0) continue;
    rows.push({ line: rows.length + 1, roll, name: name.trim(), cells: marks, total, totalUnsure });
  }
  return rows.length ? { marked, sectionLabel, month, count, rows } : null;
}

// ---------------------------------------------------------------------------
// Matching lines to students
// ---------------------------------------------------------------------------

const plainName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z\u0900-\u0dff\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .sort()
    .join(" ");
const firstWord = (s: string) => s.toLowerCase().replace(/[^a-z\u0900-\u0dff\s]/g, " ").trim().split(/\s+/)[0] ?? "";
const plainRoll = (s: string | null) => (s ?? "").replace(/^0+/, "").trim().toLowerCase();

export type RegisterMatch = {
  studentId: string | null;
  /** How it was matched: the same name, or the same roll number and first name. */
  how: "name" | "roll" | null;
};

/**
 * Each line's student. The same name first, then the same roll number with
 * the same first name; each student is taken once. A line that matches
 * nobody is left for the office to pick.
 */
export function matchRegisterRows(
  rows: readonly Pick<ParsedRegisterRow, "roll" | "name">[],
  students: readonly { studentId: string; roll: string | null; name: string }[],
): RegisterMatch[] {
  const out: RegisterMatch[] = rows.map(() => ({ studentId: null, how: null }));
  const taken = new Set<string>();
  rows.forEach((r, i) => {
    const same = students.filter((s) => !taken.has(s.studentId) && plainName(s.name) === plainName(r.name));
    // Two of the same name: the roll number decides.
    const pick = same.length > 1 ? same.find((s) => plainRoll(s.roll) === plainRoll(r.roll)) : same[0];
    if (pick && plainName(r.name)) {
      out[i] = { studentId: pick.studentId, how: "name" };
      taken.add(pick.studentId);
    }
  });
  rows.forEach((r, i) => {
    if (out[i]!.studentId || !plainRoll(r.roll)) return;
    const pick = students.find(
      (s) => !taken.has(s.studentId) && plainRoll(s.roll) === plainRoll(r.roll) && firstWord(s.name) === firstWord(r.name),
    );
    if (pick) {
      out[i] = { studentId: pick.studentId, how: "roll" };
      taken.add(pick.studentId);
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

/** The register's total against the marks read: true when they agree, or there's no total. */
export function totalAgrees(cells: ReadonlyMap<number, RegisterCell>, total: number | null): boolean {
  if (total === null) return true;
  let present = 0;
  let late = 0;
  for (const c of cells.values()) {
    if (c.code === "P") present += 1;
    if (c.code === "L") late += 1;
  }
  // Registers differ on whether late counts, so either reading agrees.
  return total === present + late || total === present;
}

export function daysIn(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}
