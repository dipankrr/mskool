import ExcelJS from "exceljs";
import {
  DRAFT_FIELDS,
  EXCEL_EXAMPLE_NAME,
  EXCEL_MARKER,
  RELATION_SHOW,
  excelColumns,
  guessColumns,
  type DraftFieldKey,
  type ExcelTarget,
} from "@repo/contracts/student-draft";
import type { DraftReadFileOutput } from "@repo/contracts";

import { refuse } from "./service-error";

/**
 * ADD MANY STUDENTS from Excel (ADR-084, mockups D3/D4). The template is made
 * here for one school's class (its sections in the dropdown); a filled file
 * is read here too, so the phone needs no spreadsheet code. Our template is
 * recognised by a hidden sheet and skips the matching step.
 */

const ROWS = 500;
const MAX_ROWS = 2000;
const MAX_COLS = 60;
const MARKER_SHEET = "mskool";

const EXAMPLE: Partial<Record<DraftFieldKey, string | Date>> = {
  name: EXCEL_EXAMPLE_NAME,
  admissionNumber: "1102",
  dateOfBirth: "12-04-2015",
  gender: "Boy",
  guardianName: "Rakesh Sharma",
  relation: "Father",
  phone: "9830122345",
  isNewAdmission: "No",
  admissionDate: "01-04-2021",
  address: "12 Park Road",
};

const TEXT_KEYS = new Set<DraftFieldKey>([
  "admissionNumber",
  "phone",
  "whatsappPhone",
  "aadhaarNumber",
  "pincode",
  "rollNumber",
  "emergencyContactPhone",
]);

const listOf = (items: string[]) => [`"${items.join(",")}"`];

function colLetter(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

export async function buildTemplate(opts: {
  classId: string;
  className: string;
  sectionId: string | null;
  sectionName: string | null;
  sectionNames: string[];
  schoolName: string;
}): Promise<{ fileName: string; base64: string }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "mskool";
  const ws = wb.addWorksheet("Students", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  const cols = excelColumns(opts.sectionId === null);
  // The name first so it stays in view; the rest in our order.
  const ordered = [cols.find((c) => c.target === "name")!, ...cols.filter((c) => c.target !== "name")];
  ws.columns = ordered.map((c) => ({
    header: c.header,
    key: c.target,
    width: c.target === "name" || c.target === "address" || c.target === "guardianName" ? 26 : 15,
  }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
  head.height = 20;

  const example: Record<string, string | Date> = { ...EXAMPLE };
  if (opts.sectionId === null) example.section = opts.sectionNames[0] ?? "";
  const ex = ws.addRow(example);
  ex.font = { italic: true, color: { argb: "FF6B7280" } };

  ordered.forEach((c, i) => {
    const letter = colLetter(i + 1);
    const field = DRAFT_FIELDS.find((f) => f.key === c.target);
    const kind = c.target === "section" ? "section" : field?.kind;
    let validation: ExcelJS.DataValidation | null = null;
    if (kind === "section") validation = { type: "list", allowBlank: true, formulae: listOf(opts.sectionNames) };
    if (kind === "gender") validation = { type: "list", allowBlank: true, formulae: listOf(["Boy", "Girl", "Other"]) };
    if (kind === "relation") {
      validation = { type: "list", allowBlank: true, formulae: listOf(Object.values(RELATION_SHOW)) };
    }
    if (kind === "yesno") validation = { type: "list", allowBlank: true, formulae: listOf(["Yes", "No"]) };
    if (kind === "blood") {
      validation = { type: "list", allowBlank: true, formulae: listOf(["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"]) };
    }
    // Dates are kept as typed text, read later as day-month-year. A real Excel date
    // would follow the PC's locale: on a US-set PC 03-11-2013 turns into 11 March.
    if (kind === "date") {
      validation = {
        type: "textLength",
        operator: "lessThanOrEqual",
        allowBlank: true,
        formulae: [20],
        showInputMessage: true,
        promptTitle: "Day-month-year",
        prompt: "Like 12-04-2015",
      };
    }
    for (let r = 2; r <= ROWS + 1; r += 1) {
      const cell = ws.getCell(`${letter}${r}`);
      if (validation) cell.dataValidation = validation;
      if (kind === "date") cell.numFmt = "@";
      if (c.target !== "section" && TEXT_KEYS.has(c.target as DraftFieldKey)) cell.numFmt = "@";
    }
  });

  const mark = wb.addWorksheet(MARKER_SHEET, { state: "veryHidden" });
  mark.getCell("A1").value = `${EXCEL_MARKER}|${opts.classId}|${opts.sectionId ?? ""}`;
  mark.getCell("A2").value = opts.schoolName;

  const buf = await wb.xlsx.writeBuffer();
  const klass = /^class\b/i.test(opts.className) ? opts.className : `Class ${opts.className}`;
  const label = `${klass}${opts.sectionName ? ` ${opts.sectionName}` : ""}`.replace(/[\\/:*?"<>|]/g, "-");
  return { fileName: `mskool - ${label}.xlsx`, base64: Buffer.from(buf as ArrayBuffer).toString("base64") };
}

const pad = (n: number) => String(n).padStart(2, "0");
const dmy = (d: Date) => `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;

/** A cell as the clerk sees it: dates as dd-mm-yyyy, formulas as their result. */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return dmy(value);
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value.trim();
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((p) => p.text).join("").trim();
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if ("text" in value) return String(value.text).trim();
    if ("error" in value) return "";
  }
  return String(value).trim();
}

/** A plain CSV (comma, semicolon or tab), quotes allowed. */
function readCsv(text: string): string[][] {
  const body = text.replace(/^﻿/, "");
  const first = body.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]!;
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i += 1;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

export type ReadFileResult = DraftReadFileOutput & { marker: { classId: string; sectionId: string | null } | null };

export async function readFile(fileName: string, base64: string): Promise<ReadFileResult> {
  const bytes = Buffer.from(base64, "base64");
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOldXls = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  if (isOldXls) {
    throw refuse("BAD_REQUEST", "This is an old .xls file. Open it in Excel and save it as .xlsx, then choose it again.");
  }

  let grid: string[][] = [];
  // A CSV has no sheet name; the file name may be an Android id.
  let sheetName = "CSV";
  let marker: ReadFileResult["marker"] = null;
  if (isZip) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    } catch {
      throw refuse("BAD_REQUEST", "We couldn't open this file. Save it as .xlsx or .csv and try again.");
    }
    const markSheet = wb.getWorksheet(MARKER_SHEET);
    const mark = markSheet ? cellText(markSheet.getCell("A1").value) : "";
    if (mark.startsWith(EXCEL_MARKER)) {
      const [, classId, sectionId] = mark.split("|");
      marker = { classId: classId ?? "", sectionId: sectionId || null };
    }
    const sheet = wb.worksheets.find((w) => w.name !== MARKER_SHEET && w.state === "visible" && w.actualRowCount > 0);
    if (!sheet) throw refuse("BAD_REQUEST", "This file has no rows.");
    sheetName = sheet.name;
    const width = Math.min(sheet.columnCount, MAX_COLS);
    sheet.eachRow({ includeEmpty: true }, (row, n) => {
      if (grid.length > MAX_ROWS + 10) return;
      const cells: string[] = [];
      for (let c = 1; c <= width; c += 1) {
        const cell = row.getCell(c);
        // A merged title repeats in every cell it covers; keep it once.
        cells.push(cell.isMerged && cell.master !== cell ? "" : cellText(cell.value));
      }
      grid[n - 1] = cells;
    });
    grid = Array.from(grid, (r) => r ?? []);
  } else {
    if (!/\.(csv|txt)$/i.test(fileName) && bytes.includes(0)) {
      throw refuse("BAD_REQUEST", "Choose an Excel (.xlsx) or .csv file.");
    }
    grid = readCsv(bytes.toString("utf8")).map((r) => r.slice(0, MAX_COLS));
  }

  // The header is the first row, in the first ten, with two or more different cells.
  const headAt = grid.slice(0, 10).findIndex((r) => new Set(r.filter((c) => c)).size >= 2);
  if (headAt < 0) throw refuse("BAD_REQUEST", "We couldn't find a header row in this file.");
  const rawHead = grid[headAt]!;
  let body = grid.slice(headAt + 1).filter((r) => r.some((c) => c));
  const width = Math.max(rawHead.length, ...body.map((r) => r.length));
  const used = Array.from({ length: width }, (_, i) => Boolean(rawHead[i]) || body.some((r) => r[i]));
  const keep = used.flatMap((u, i) => (u ? [i] : []));
  const headers = keep.map((i) => rawHead[i] || `Column ${colLetter(i + 1)}`);
  body = body.map((r) => keep.map((i) => r[i] ?? ""));

  const ours = marker !== null;
  const guesses: (ExcelTarget | null)[] = ours
    ? headers.map((h) => {
        const hit = excelColumns(true).find((c) => c.header.toLowerCase() === h.trim().toLowerCase());
        return hit?.target ?? null;
      })
    : guessColumns(
        headers,
        keep.map((_, i) => body.slice(0, 8).map((r) => r[i] ?? "")),
      );
  // A real date pasted into a text-formatted date column arrives as its serial
  // number (42007); turn it back into the day it stands for.
  if (isZip) {
    guesses.forEach((g, i) => {
      if (g !== "dateOfBirth" && g !== "admissionDate") return;
      body.forEach((r) => {
        if (/^\d{5}$/.test(r[i] ?? "")) r[i] = dmy(new Date(Date.UTC(1899, 11, 30) + Number(r[i]) * 86_400_000));
      });
    });
  }
  const nameAt = guesses.indexOf("name");
  if (nameAt >= 0) body = body.filter((r) => r[nameAt] !== EXCEL_EXAMPLE_NAME);
  if (body.length > MAX_ROWS) {
    throw refuse("BAD_REQUEST", `This file has ${body.length} rows. Split it into files of ${MAX_ROWS} or fewer.`);
  }

  return {
    ours,
    otherTarget: false,
    marker,
    sheetName,
    headers,
    samples: keep.map((_, i) =>
      [...new Set(body.map((r) => r[i] ?? "").filter((v) => v))].slice(0, 3),
    ),
    rows: body,
    guesses,
  };
}
