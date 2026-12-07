import {
  DRAFT_FIELDS,
  GENDER_SHOW,
  RELATION_SHOW,
  draftField,
  readBloodGroup,
  readDate,
  readGender,
  readPhone,
  readRelation,
  readYesNo,
  showDate,
  type DraftFieldKey,
  type DraftValues,
} from "@repo/contracts/student-draft";

/** A sheet column: a draft field, or the photo / section columns the phone adds. */
export type ColumnKey = DraftFieldKey | "photo" | "section";

export type Column = { key: ColumnKey; label: string; width: number };

const WIDTH: Partial<Record<ColumnKey, number>> = {
  photo: 64,
  section: 76,
  admissionNumber: 92,
  dateOfBirth: 108,
  gender: 76,
  guardianName: 160,
  relation: 96,
  phone: 120,
  isNewAdmission: 84,
  admissionDate: 108,
  address: 200,
  rollNumber: 64,
  bloodGroup: 72,
  pincode: 84,
  aadhaarNumber: 140,
  email: 180,
  medicalConditions: 180,
};

export const NAME_WIDTH = 168;

/** Columns in sheet order: core fields always, extras when chosen or already filled. */
export function sheetColumns(opts: {
  photo: boolean;
  section: boolean;
  extras: ReadonlySet<DraftFieldKey>;
  filled: ReadonlySet<string>;
}): Column[] {
  const cols: Column[] = [];
  // Roll number sits right beside the name, where a register keeps it.
  if (opts.extras.has("rollNumber") || opts.filled.has("rollNumber")) {
    cols.push({ key: "rollNumber", label: draftField("rollNumber").short, width: WIDTH.rollNumber! });
  }
  if (opts.photo) cols.push({ key: "photo", label: "Photo", width: WIDTH.photo! });
  if (opts.section) cols.push({ key: "section", label: "Section", width: WIDTH.section! });
  // Relation sits beside the guardian; the rest follow the field list.
  for (const f of DRAFT_FIELDS) {
    if (f.key === "name" || f.key === "rollNumber") continue;
    if (!f.core && !opts.extras.has(f.key) && !opts.filled.has(f.key)) continue;
    cols.push({ key: f.key, label: f.short, width: WIDTH[f.key] ?? 120 });
  }
  return cols;
}

/** Every key any row has a value for. */
export function filledKeys(rows: { values: Record<string, string> }[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) for (const [k, v] of Object.entries(r.values)) if (v.trim()) out.add(k);
  return out;
}

/** What the cell shows: the value read and tidied when it reads, else as typed. */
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
  if (kind === "phone") return readPhone(v) ?? v;
  if (kind === "yesno") {
    const y = readYesNo(v);
    return y === null ? v : y ? "Yes" : "No";
  }
  if (kind === "blood") {
    const b = readBloodGroup(v);
    return b ? b.replace("_positive", "+").replace("_negative", "−").toUpperCase() : v;
  }
  return v;
}

/** Choices for picker columns; null for typed ones. */
export function choicesFor(key: DraftFieldKey): { value: string; label: string }[] | null {
  const kind = draftField(key).kind;
  if (kind === "gender") return [
    { value: "Boy", label: "Boy" },
    { value: "Girl", label: "Girl" },
    { value: "Other", label: "Other" },
  ];
  if (kind === "relation") {
    return Object.values(RELATION_SHOW).map((label) => ({ value: label, label }));
  }
  if (kind === "yesno") return [
    { value: "Yes", label: "Yes" },
    { value: "No", label: "No" },
  ];
  if (kind === "blood") {
    return ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"].map((v) => ({ value: v, label: v }));
  }
  return null;
}

export function sameValues(a: DraftValues, b: DraftValues): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<DraftFieldKey>;
  for (const k of keys) if ((a[k] ?? "") !== (b[k] ?? "")) return false;
  return true;
}

/** A v4 UUID: the phone names new draft rows itself (ADR-084). */
export function newRowId(): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  const s = hex.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
