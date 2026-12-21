import { todayIso } from "@/lib/format";

import { deskCopy } from "./copy";
import { capitalize, fullName, longDate } from "./format";
import { BLOOD } from "./student-panel";
import { OPTIONAL_COLUMNS, type ColumnKey, type RosterRow } from "./types";

/**
 * THE COLUMNS MENU'S CHOICES AND WHERE THEY ARE KEPT.
 *
 * Guardian, attendance and dues have their own drawn cells in the table; the
 * record fields below are plain text, so the table and Export read them from
 * the same `recordText`. Visibility lives in this browser's localStorage.
 */

export const COLUMNS_KEY = "mskool.students.desk.columns.v1";

/** Shown until the reader chooses: the mockup's three. */
export const DEFAULT_SHOWN: Record<ColumnKey, boolean> = Object.fromEntries(
  OPTIONAL_COLUMNS.map((key) => [key, key === "guardian" || key === "attendance" || key === "dues"]),
) as Record<ColumnKey, boolean>;

export type RecordColumn = Exclude<ColumnKey, "guardian" | "attendance" | "dues">;
export const RECORD_COLUMNS = OPTIONAL_COLUMNS.filter(
  (key): key is RecordColumn => key !== "guardian" && key !== "attendance" && key !== "dues",
);

export function readShown(): Record<ColumnKey, boolean> {
  try {
    const saved = JSON.parse(window.localStorage.getItem(COLUMNS_KEY) ?? "null") as Partial<
      Record<ColumnKey, boolean>
    > | null;
    if (!saved || typeof saved !== "object") return DEFAULT_SHOWN;
    const next = { ...DEFAULT_SHOWN };
    for (const key of OPTIONAL_COLUMNS) {
      if (typeof saved[key] === "boolean") next[key] = saved[key];
    }
    return next;
  } catch {
    return DEFAULT_SHOWN;
  }
}

export function saveShown(shown: Record<ColumnKey, boolean>): void {
  try {
    window.localStorage.setItem(COLUMNS_KEY, JSON.stringify(shown));
  } catch {
    // No storage: the choice lives for this visit only.
  }
}

/** Whole years between a birthday and today. */
export function ageOn(dateOfBirth: string | null, today = todayIso()): number | null {
  if (!dateOfBirth) return null;
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  if (!y || !m || !d || !ty || !tm || !td) return null;
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

/** A record column's text, or null when nothing is stored. */
export function recordText(row: RosterRow, key: RecordColumn): string | null {
  switch (key) {
    case "dateOfBirth":
      return row.dateOfBirth ? longDate(row.dateOfBirth) : null;
    case "age": {
      const age = ageOn(row.dateOfBirth);
      return age == null ? null : deskCopy.row.age(age);
    }
    case "gender":
      return row.gender ? deskCopy.panel.details.genders[row.gender] : null;
    case "admissionDate":
      return row.admissionDate ? longDate(row.admissionDate) : null;
    case "bloodGroup":
      return row.bloodGroup ? (BLOOD[row.bloodGroup] ?? row.bloodGroup) : null;
    case "religion":
      return row.religion;
    case "category":
      return row.category;
    case "motherTongue":
      return row.motherTongue;
    case "phone":
      return row.phone;
    case "email":
      return row.email;
    case "address":
      return [row.address, row.city].filter(Boolean).join(", ") || null;
    case "aadhaar":
      return row.aadhaarMasked;
    case "medical":
      return row.medicalConditions;
  }
}

/** The status pill a row carries, if any (left status, inactive, no section). */
export function rowPills(row: RosterRow): { label: string; tone: "good" | "bad" | "warn" }[] {
  const pills: { label: string; tone: "good" | "bad" | "warn" }[] = [];
  const status = row.enrollmentStatus;
  if (status === "graduated") pills.push({ label: deskCopy.row.status.graduated, tone: "good" });
  else if (status === "transferred_out" || status === "withdrawn" || status === "expelled") {
    pills.push({ label: deskCopy.row.status[status], tone: "bad" });
  } else if (row.status === "inactive") {
    pills.push({ label: deskCopy.row.status.inactive, tone: "bad" });
  }
  // Said only when the row really has no section: some "admitted" rows carry one.
  if (row.status === "active" && status != null && !row.sectionId) {
    pills.push({ label: deskCopy.row.status.noSection, tone: "warn" });
  }
  return pills;
}

/** CSV of these rows with the visible columns, Excel-friendly (BOM, CRLF). */
export function rowsToCsv(
  rows: RosterRow[],
  visible: { guardian: boolean; attendance: boolean; dues: boolean; record: RecordColumn[] },
): string {
  const c = deskCopy.columns;
  const header = [
    c.student,
    c.admissionNo,
    c.class,
    c.sectionFull,
    c.roll,
    c.statusCol,
    ...(visible.guardian ? [c.guardian, c.guardianPhone] : []),
    ...(visible.attendance ? [c.attendancePercent] : []),
    ...(visible.dues ? [c.duesNow] : []),
    ...visible.record.map((key) => c.record[key]),
  ];
  const lines = rows.map((row) => [
    fullName(row),
    row.admissionNumber,
    row.className ?? "",
    row.sectionName ?? "",
    row.rollNumber ?? "",
    rowPills(row).map((p) => p.label).join("; ") || (row.enrollmentStatus ? (row.enrollmentStatus === "active" ? deskCopy.panel.studying : ((deskCopy.row.status as Record<string, string>)[row.enrollmentStatus] ?? capitalize(row.enrollmentStatus))) : ""),
    ...(visible.guardian ? [row.guardian?.name ?? "", row.guardian?.phone ?? ""] : []),
    ...(visible.attendance ? [row.attendancePercent == null ? "" : String(row.attendancePercent)] : []),
    ...(visible.dues ? [row.dues?.amount ?? ""] : []),
    ...visible.record.map((key) => recordText(row, key) ?? ""),
  ]);
  const escape = (cell: string) => {
    // A leading = + - @ would run as a formula in Excel.
    const safe = /^[=+\-@]/.test(cell) ? `'${cell}` : cell;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `${String.fromCharCode(0xfeff)}${[header, ...lines].map((line) => line.map(escape).join(",")).join("\r\n")}\r\n`;
}

export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
