import {
  chatbotQuestion,
  missingLines,
  parseChatbotAnswer,
  readDate,
  readPhone,
  readRow,
  sameChildKey,
} from "@repo/contracts/student-draft";

import { newRowId, sheetColumns, showCell } from "../screens/add-many/cells";

/** Add many (ADR-084): the shared cell rules the phone shows before the server answers. */
describe("reading cells", () => {
  it("reads dates the way registers write them", () => {
    expect(readDate("12/04/2015")).toBe("2015-04-12");
    expect(readDate("12-4-15")).toBe("2015-04-12");
    expect(readDate("12 Apr 2015")).toBe("2015-04-12");
    expect(readDate("2015-04-12")).toBe("2015-04-12");
    expect(readDate("31/02/2015")).toBeNull();
    expect(readDate("?-06-2016")).toBeNull();
  });

  it("reads Indian mobiles", () => {
    expect(readPhone("+91 98301-22345")).toBe("9830122345");
    expect(readPhone("098301 22345")).toBe("9830122345");
    expect(readPhone("12345")).toBeNull();
  });

  it("shows a cell tidied when it reads", () => {
    expect(showCell("dateOfBirth", "2015-04-12")).toBe("12 Apr 2015");
    expect(showCell("gender", "f")).toBe("Girl");
    expect(showCell("relation", "s/o")).toBe("Father");
    expect(showCell("isNewAdmission", "old")).toBe("No");
    expect(showCell("dateOfBirth", "soon")).toBe("soon");
  });
});

describe("a row's problems", () => {
  it("is ready with a name, birth date and gender", () => {
    const { row, problems } = readRow({ name: "Aarav Sharma", dateOfBirth: "12-04-2015", gender: "M" });
    expect(row?.lastName).toBe("Sharma");
    expect(problems.filter((p) => p.blocks)).toEqual([]);
  });

  it("blocks on what the chatbot wasn't sure of", () => {
    const { row, problems } = readRow({ name: "Su?ir Das", dateOfBirth: "12-04-2015", gender: "M" }, ["name"]);
    expect(row).toBeNull();
    expect(problems.map((p) => p.kind)).toContain("unsure");
  });

  it("saves without a guardian when the phone is missing, as a note", () => {
    const { row, problems } = readRow({ name: "Meera Iyer", dateOfBirth: "2016-06-01", gender: "F", guardianName: "Ravi Iyer" });
    expect(row?.guardian).toBeNull();
    expect(problems).toEqual([expect.objectContaining({ blocks: false, field: "phone" })]);
  });

  it("names the same child by name and birth date", () => {
    expect(sameChildKey({ name: "Twin Roy", dateOfBirth: "21-09-2015" })).toBe(
      sameChildKey({ name: "twin roy", dateOfBirth: "2015-09-21" }),
    );
  });
});

describe("the chatbot's reply", () => {
  const reply = [
    "Page 1 · 3 students",
    "| Line | Name | DOB |",
    "|---|---|---|",
    "| 1 | Aarav Sharma | 12-04-2015 |",
    "",
    "Unclear: P1 line 2: name, Su?ir",
    "",
    "```",
    "MSKOOL v1|SPS|5-B|3",
    "pages|3",
    "page|line|name|dob|sex|phone",
    "1|1|Aarav Sharma|12-04-2015|M|9830122345",
    "1|2|Su?ir Das|03-01-2015|M|",
    "```",
  ].join("\n");

  it("reads the code block, not the tables above it", () => {
    const block = parseChatbotAnswer(reply);
    expect(block?.marked).toBe(true);
    expect(block?.classSection).toBe("5-B");
    expect(block?.rows).toHaveLength(2);
    expect(block?.rows[1]).toMatchObject({ page: 1, line: 2, unsure: ["name"] });
    expect(block?.rows[0]?.values).toMatchObject({ name: "Aarav Sharma", gender: "M", phone: "9830122345" });
  });

  it("finds the line the chatbot counted but didn't send", () => {
    expect(missingLines(parseChatbotAnswer(reply)!)).toEqual([{ page: 1, line: 3 }]);
  });

  it("never makes gaps on a page the answer doesn't mention", () => {
    const page10 = reply.replace(/\n1\|(\d)\|/g, "\n10|$1|");
    const block = parseChatbotAnswer(page10)!;
    expect(block.rows.every((r) => r.page === 10)).toBe(true);
    expect(missingLines(block)).toEqual([{ page: 10, line: 3 }]);
  });

  it("falls back to a plain table", () => {
    const block = parseChatbotAnswer("| Student name | Date of birth |\n|--|--|\n| Kabir Khan | 02-09-2015 |\n");
    expect(block?.marked).toBe(false);
    expect(block?.rows[0]?.values).toEqual({ name: "Kabir Khan", dateOfBirth: "02-09-2015" });
  });

  it("returns null for text with no students", () => {
    expect(parseChatbotAnswer("Sure! Send me the photos.")).toBeNull();
  });

  it("asks for the section column only for a whole class", () => {
    const base = { schoolName: "SPS", schoolCode: "SPS", className: "5", sectionNames: ["A", "B"], session: "2026-27", fields: ["name" as const] };
    expect(chatbotQuestion({ ...base, sectionName: null })).toContain("page|line|section|name");
    expect(chatbotQuestion({ ...base, sectionName: "B" })).toContain("page|line|name");
  });
});

describe("the sheet", () => {
  it("shows extra columns only once chosen or filled", () => {
    const keys = (filled: string[]) =>
      sheetColumns({ photo: true, section: false, extras: new Set(), filled: new Set(filled) }).map((c) => c.key);
    expect(keys([])).not.toContain("bloodGroup");
    expect(keys(["bloodGroup"])).toContain("bloodGroup");
    expect(keys([])[0]).toBe("photo");
  });

  it("names new rows with v4 UUIDs", () => {
    expect(newRowId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
