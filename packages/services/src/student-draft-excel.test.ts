import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { guessColumns, otherClassRows, readClassName, readRow } from "@repo/contracts/student-draft";

import { buildTemplate, readFile } from "./student-draft-excel";

const CLASS = "11111111-1111-4111-8111-111111111111";
const SECTION = "22222222-2222-4222-8222-222222222222";

async function fill(base64: string, rows: (string | Date)[][]): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(base64, "base64") as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Students")!;
  rows.forEach((r, i) => r.forEach((v, c) => (ws.getRow(i + 3).getCell(c + 1).value = v)));
  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer).toString("base64");
}

describe("Add many from Excel (ADR-084)", () => {
  it("our template comes back recognised, example row skipped, dates as dd-mm-yyyy", async () => {
    const t = await buildTemplate({
      classId: CLASS,
      className: "6",
      sectionId: null,
      sectionName: null,
      sectionNames: ["A", "B"],
      schoolName: "Test School",
    });
    expect(t.fileName).toBe("mskool - Class 6.xlsx");
    // Name, Section, Admission number, Birth date …
    const filled = await fill(t.base64, [
      ["Diya Patel", "B", "0042", new Date(Date.UTC(2015, 0, 3)), "Girl"],
      ["Kabir Das", "A", "", "", "Boy"],
    ]);
    const out = await readFile("filled.xlsx", filled);
    expect(out.ours).toBe(true);
    expect(out.marker).toEqual({ classId: CLASS, sectionId: null });
    expect(out.headers.slice(0, 5)).toEqual(["Name", "Section", "Admission number", "Birth date", "Gender"]);
    expect(out.guesses.slice(0, 5)).toEqual(["name", "section", "admissionNumber", "dateOfBirth", "gender"]);
    expect(out.rows).toHaveLength(2);
    expect(out.rows[0]!.slice(0, 5)).toEqual(["Diya Patel", "B", "0042", "03-01-2015", "Girl"]);
  });

  it("a section's template has no section column", async () => {
    const t = await buildTemplate({
      classId: CLASS,
      className: "6",
      sectionId: SECTION,
      sectionName: "B",
      sectionNames: ["A", "B"],
      schoolName: "Test School",
    });
    expect(t.fileName).toBe("mskool - Class 6 B.xlsx");
    const out = await readFile("x.xlsx", t.base64);
    expect(out.headers).not.toContain("Section");
    expect(out.marker).toEqual({ classId: CLASS, sectionId: SECTION });
    expect(out.rows).toHaveLength(0);
  });

  it("another program's CSV gets guesses from headers and values", async () => {
    const csv = [
      "Sl,Student Name,DOB,Sex,Father's Name,Mobile No.,Adm No,Doa,Bus Route,Col",
      '1,Aarav Sharma,12/04/2014,M,Rakesh Sharma,98301 22345,SPS/1021,01/04/2020,R2,9830100000',
      '2,"Patel, Diya",03-Jan-14,F,Mukesh Patel,9830122346,SPS/1022,15/06/2021,R5,',
      ",,,,,,,,,",
    ].join("\r\n");
    const out = await readFile("old.csv", Buffer.from(csv).toString("base64"));
    expect(out.ours).toBe(false);
    expect(out.rows).toHaveLength(2);
    expect(out.rows[1]![1]).toBe("Patel, Diya");
    expect(out.guesses).toEqual([
      null,
      "name",
      "dateOfBirth",
      "gender",
      "guardianName",
      "phone",
      "admissionNumber",
      "admissionDate",
      null,
      null,
    ]);
  });

  it("a register with a merged title row and a Sr No column", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Student Register");
    ws.addRow(["Sunrise Public School - Student Register"]);
    ws.addRow([]);
    ws.addRow(["Sr. No", "Adm. No.", "Student's Name", "Sec", "D.O.B", "Gender"]);
    ws.addRow([1, "SR/2201", "Riya Sen", "A", new Date(Date.UTC(2014, 0, 5)), "F"]);
    ws.mergeCells("A1:F1");
    const b64 = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer).toString("base64");
    const out = await readFile("register.xlsx", b64);
    expect(out.headers[0]).toBe("Sr. No");
    expect(out.guesses).toEqual([null, "admissionNumber", "name", "section", "dateOfBirth", "gender"]);
    expect(out.rows).toEqual([["1", "SR/2201", "Riya Sen", "A", "05-01-2014", "F"]]);
  });

  it("old .xls files are refused with a way out", async () => {
    const xls = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]).toString("base64");
    await expect(readFile("old.xls", xls)).rejects.toThrow(/save it as \.xlsx/i);
  });

  it("guesses each of ours once", () => {
    expect(guessColumns(["Name", "Student Name", "Phone", "Mobile"], [[], [], [], []])).toEqual([
      "name",
      null,
      "phone",
      null,
    ]);
  });
});

describe("a list with other classes in it", () => {
  it("reads a class however it is written, and never guesses", () => {
    for (const x of ["II", "2", "Class 2", "2nd", "Std. II", "II-B", "2 B", "two"]) expect(readClassName(x), x).toBe("2");
    expect(readClassName("Class 11 Science")).toBe("11");
    expect(readClassName("U.K.G")).toBe("ukg");
    for (const x of ["", "Rose", "A", "10+2", "101", "Total"]) expect(readClassName(x), x).toBeNull();
  });

  it("finds only the rows that plainly name another class", () => {
    const rows = [["Arjun", "I"], ["Neel", "II"], ["Isha", ""], ["Mou", "Rose"], ["Rik", "1 A"]];
    expect(otherClassRows(["Name", "Class"], rows, "Class 1")).toEqual({ rows: new Set([1]), names: ["II"] });
    // No Class column, or a class whose own name says nothing: nothing is judged.
    expect(otherClassRows(["Name", "Sec"], rows, "Class 1").rows.size).toBe(0);
    expect(otherClassRows(["Name", "Class"], rows, "Rose").rows.size).toBe(0);
  });

  it("says a birth or admission date in the future before saving", () => {
    const row = { name: "Isha Pal", gender: "F", dateOfBirth: "15/11/2090" };
    expect(readRow(row).row).toBeNull();
    expect(readRow(row).problems.map((p) => p.message)).toEqual(["Birth date is in the future. Check the year"]);
    expect(readRow({ ...row, dateOfBirth: "15/11/2019", admissionDate: "1/4/2090" }).row).toBeNull();
  });
});
