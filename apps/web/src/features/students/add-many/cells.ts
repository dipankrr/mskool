import {
  DRAFT_FIELDS,
  GENDER_SHOW,
  RELATION_SHOW,
  draftField,
  missingLines,
  plainHeader,
  readBloodGroup,
  readDate,
  readGender,
  readPhone,
  readRelation,
  readYesNo,
  showDate,
  tidyName,
  type DraftFieldKey,
  type ParsedBlock,
} from "@repo/contracts/student-draft";

import { addManyCopy } from "./copy";

/**
 * The sheet's columns and cells (ADR-084), shared by the draft sheet and the
 * saved-students sheet. A cell holds text exactly as typed; what it shows is
 * that text read and tidied by the shared rules, so "m" shows Boy and
 * "12/4/16" shows 12 Apr 2016, and a cell that doesn't read shows as typed.
 */

export type ColKey = DraftFieldKey | "section";
export type CellKind = "text" | "date" | "phone" | "choice";

export type Column = {
  key: ColKey;
  label: string;
  width: number;
  kind: CellKind;
  choices: { value: string; label: string }[] | null;
  /** Shown unless hidden; the rest live under Columns. */
  core: boolean;
};

const WIDTH: Partial<Record<ColKey, number>> = {
  name: 220,
  section: 96,
  admissionNumber: 116,
  dateOfBirth: 128,
  gender: 92,
  guardianName: 190,
  relation: 116,
  phone: 132,
  isNewAdmission: 112,
  admissionDate: 128,
  address: 260,
  rollNumber: 72,
  bloodGroup: 84,
  religion: 120,
  category: 110,
  pincode: 96,
  aadhaarNumber: 150,
  email: 200,
  medicalConditions: 200,
  emergencyContactName: 170,
  emergencyContactPhone: 132,
};

export function kindOf(key: DraftFieldKey): CellKind {
  const k = draftField(key).kind;
  if (k === "date") return "date";
  if (k === "phone") return "phone";
  if (k === "text") return "text";
  return "choice";
}

export function choicesFor(key: DraftFieldKey): { value: string; label: string }[] | null {
  const kind = draftField(key).kind;
  if (kind === "gender") return ["Boy", "Girl", "Other"].map((v) => ({ value: v, label: v }));
  if (kind === "relation") return Object.values(RELATION_SHOW).map((v) => ({ value: v, label: v }));
  if (kind === "yesno") return ["Yes", "No"].map((v) => ({ value: v, label: v }));
  if (kind === "blood") return ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"].map((v) => ({ value: v, label: v }));
  return null;
}

/**
 * Columns in sheet order: Name first (pinned), Roll beside it when used, the
 * section when the sheet holds a whole class, then the field list. Extras show
 * when chosen or when any row already has a value for them.
 */
export function sheetColumns(opts: {
  section: { id: string; name: string }[] | null;
  extras: ReadonlySet<DraftFieldKey>;
  hidden: ReadonlySet<ColKey>;
  filled: ReadonlySet<string>;
}): Column[] {
  const out: Column[] = [];
  const push = (key: DraftFieldKey) => {
    const f = draftField(key);
    out.push({ key, label: f.short, width: WIDTH[key] ?? 130, kind: kindOf(key), choices: choicesFor(key), core: f.core });
  };
  push("name");
  if (opts.extras.has("rollNumber") || opts.filled.has("rollNumber")) push("rollNumber");
  if (opts.section) {
    out.push({
      key: "section",
      label: addManyCopy.sheet.section,
      width: WIDTH.section!,
      kind: "choice",
      choices: opts.section.map((x) => ({ value: x.id, label: x.name })),
      core: true,
    });
  }
  for (const f of DRAFT_FIELDS) {
    if (f.key === "name" || f.key === "rollNumber") continue;
    if (!f.core && !opts.extras.has(f.key) && !opts.filled.has(f.key)) continue;
    push(f.key);
  }
  return out.filter((c) => c.key === "name" || !opts.hidden.has(c.key));
}

/** Every key any row has a value for. */
export function filledKeys(rows: readonly { values: Record<string, string> }[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) for (const [k, v] of Object.entries(r.values)) if (v.trim()) out.add(k);
  return out;
}

/** What a cell shows: the value read and tidied when it reads, else as typed. */
export function showCell(key: DraftFieldKey, raw: string | undefined): string {
  const v = (raw ?? "").trim();
  if (!v) return "";
  const kind = draftField(key).kind;
  if (kind === "date") {
    const iso = readDate(v);
    return iso ? showDate(iso) : v;
  }
  if (kind === "gender") {
    const g = readGender(v);
    return g ? GENDER_SHOW[g] : v;
  }
  if (kind === "relation") {
    const r = readRelation(v);
    return r ? RELATION_SHOW[r] : v;
  }
  if (kind === "phone") {
    const p = readPhone(v);
    return p ? `${p.slice(0, 5)} ${p.slice(5)}` : v;
  }
  if (kind === "yesno") {
    const y = readYesNo(v);
    return y === null ? v : y ? "Yes" : "No";
  }
  if (kind === "blood") {
    const b = readBloodGroup(v);
    return b ? b.replace("_positive", "+").replace("_negative", "−").toUpperCase() : v;
  }
  // Names show as they will be saved: "SUMAN  das" → "Suman Das". Spelling is never touched.
  if (key === "name" || key === "guardianName") return tidyName(v);
  return v;
}

/** A v4 UUID: the browser names new draft rows itself, so edits can follow at once. */
export function newRowId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  const x = hex.join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** "Sec. B", "b" and "6-B" all name section B. */
export function plainSection(raw: string): string {
  const x = raw.toLowerCase().replace(/\b(section|sec|div)\b\.?/g, "").replace(/[\s.\-·]/g, "");
  return x.replace(/^\d+(?=[a-z]+$)/, "");
}

export function sectionFinder(sections: readonly { id: string; name: string }[]) {
  const byName = new Map(sections.map((x) => [plainSection(x.name), x.id]));
  return (raw: string | null | undefined): string | null => {
    if (!raw) return null;
    if (sections.some((x) => x.id === raw)) return raw;
    return byName.get(plainSection(raw)) ?? null;
  };
}

/** A block of copied cells (Excel, Sheets: tab-separated lines). */
export function parseClipboard(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  return lines.map((l) => l.split("\t"));
}

// ---------------------------------------------------------------------------
// Imports as draft rows
// ---------------------------------------------------------------------------

export type ImportRow = {
  id: string;
  sectionId: string;
  position: number;
  page: number | null;
  line: number | null;
  missingLine: boolean;
  values: Record<string, string>;
  unsure: string[];
  notSameAs: string[];
};

/** A read file as draft rows: each column where it was matched; null skips it. */
export function excelRows(
  rows: string[][],
  targets: (string | null)[],
  opts: { sectionId: string | null; sections: { id: string; name: string }[]; isNew?: string; lastPosition: number },
): { rows: ImportRow[]; unknownSection: number } {
  const find = sectionFinder(opts.sections);
  const fallback = opts.sectionId ?? opts.sections[0]?.id ?? "";
  const sectionAt = targets.indexOf("section");
  let unknownSection = 0;
  let next = Math.max(opts.lastPosition + 1, 0);
  const out = rows.flatMap((cells) => {
    const values: Record<string, string> = opts.isNew ? { isNewAdmission: opts.isNew } : {};
    targets.forEach((t, i) => {
      const v = (cells[i] ?? "").trim();
      if (t && t !== "section" && v) values[t] = v;
    });
    if (!values.name) return [];
    let sectionId = opts.sectionId;
    if (!sectionId) {
      const named = sectionAt >= 0 ? find(cells[sectionAt] ?? "") : null;
      if (!named) unknownSection += 1;
      sectionId = named ?? fallback;
    }
    return [{ id: newRowId(), sectionId, position: Math.min(30000, next++), page: null, line: null, missingLine: false, values, unsure: [], notSameAs: [] }];
  });
  return { rows: out, unknownSection };
}

/**
 * A pasted chatbot answer as draft rows: one per student, plus an empty
 * "missing line" row for each line counted but not sent. `replacePages`
 * names only pages that have students in this answer.
 */
export function paperRows(
  block: ParsedBlock,
  opts: { sectionFor: (name: string | null) => string | null; fallbackSection: string; isNew?: string; lastPosition: number },
): { rows: ImportRow[]; replacePages: number[]; unknownSection: number } {
  const base: Record<string, string> = opts.isNew ? { isNewAdmission: opts.isNew } : {};
  let unknownSection = 0;
  let next = Math.max(opts.lastPosition + 1, 0);
  const position = (page: number | null, line: number | null) => (page && line ? Math.min(30000, page * 100 + line) : Math.min(30000, next++));
  const rows: ImportRow[] = block.rows.map((r) => {
    const sectionId = opts.sectionFor(r.section);
    if (!sectionId) unknownSection += 1;
    return {
      id: newRowId(),
      sectionId: sectionId ?? opts.fallbackSection,
      position: position(r.page, r.line),
      page: r.page,
      line: r.line,
      missingLine: false,
      values: { ...base, ...(r.values as Record<string, string>) },
      unsure: r.unsure,
      notSameAs: [],
    };
  });
  for (const g of missingLines(block)) {
    const neighbour = rows.find((r) => r.page === g.page);
    rows.push({
      id: newRowId(),
      sectionId: neighbour?.sectionId ?? opts.fallbackSection,
      position: position(g.page, g.line),
      page: g.page,
      line: g.line,
      missingLine: true,
      values: { ...base },
      unsure: [],
      notSameAs: [],
    });
  }
  const replacePages = block.marked ? [...new Set(block.rows.flatMap((r) => (r.page ? [r.page] : [])))].sort((a, b) => a - b) : [];
  return { rows, replacePages, unknownSection };
}

// ---------------------------------------------------------------------------
// Column matches remembered per school in this browser
// ---------------------------------------------------------------------------

const KEY = "mskool.addMany.columns";
type Store = Record<string, Record<string, string>>;

function readStore(): Store {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Store;
  } catch {
    return {};
  }
}

export function rememberColumns(schoolId: string, headers: string[], targets: (string | null)[]) {
  const all = readStore();
  const mine = { ...all[schoolId] };
  headers.forEach((h, i) => {
    const k = plainHeader(h);
    if (k) mine[k] = targets[i] ?? "skip";
  });
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all, [schoolId]: mine }));
  } catch {
    /* private mode: matching just isn't remembered */
  }
}

/** The server's guesses, with what this school matched before winning. Each of ours once. */
export function withRemembered(schoolId: string, headers: string[], guesses: (string | null)[]): (string | null)[] {
  const remembered = readStore()[schoolId] ?? {};
  const mine = headers.map((h) => remembered[plainHeader(h)]);
  const used = new Set(mine.filter((t): t is string => Boolean(t) && t !== "skip"));
  return headers.map((_, i) => {
    const r = mine[i];
    if (r !== undefined) return r === "skip" ? null : r;
    const g = guesses[i] ?? null;
    if (!g || used.has(g)) return null;
    used.add(g);
    return g;
  });
}

/** Do a column's sample values look like what it is matched to? */
export function samplesFit(target: string | null, samples: string[]): boolean {
  if (!target || target === "section" || target === "name") return true;
  const vals = samples.filter((v) => v.trim());
  if (vals.length === 0) return true;
  const kind = draftField(target as DraftFieldKey).kind;
  const ok = (fn: (v: string) => unknown) => vals.every((v) => fn(v) !== null);
  if (kind === "date") return ok(readDate);
  if (kind === "phone") return ok(readPhone);
  if (kind === "gender") return ok(readGender);
  if (kind === "relation") return ok(readRelation);
  if (kind === "yesno") return ok(readYesNo);
  if (kind === "blood") return ok(readBloodGroup);
  return true;
}
