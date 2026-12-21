import { guessColumns, missingLines, parseChatbotAnswer, readRow } from "@repo/contracts/student-draft";

import { paperRows } from "../screens/add-many/paper-rows";

/**
 * Add many (ADR-084): replies written the way real chatbots format them,
 * run through the same reader and paste logic the phone uses.
 */
const SEC = { A: "aaaaaaaa-0000-4000-8000-000000000001", B: "bbbbbbbb-0000-4000-8000-000000000002" };
const sectionFor = (name: string | null) =>
  name ? (SEC as Record<string, string>)[name.trim().toUpperCase()] ?? null : null;
const paste = (text: string, lastPosition = -1, isNew = "No") => {
  const block = parseChatbotAnswer(text);
  if (!block) throw new Error("not read");
  return { block, ...paperRows(block, { sectionFor, fallbackSection: SEC.A, isNew, lastPosition }) };
};

// ChatGPT: tables per page, an unclear list, then the block.
const chatgpt = `Here's what I could read from the two pages.

### Page 1 · 4 students

| Line | Name | DOB | Sex | Guardian | Phone |
|---|---|---|---|---|---|
| 1 | Aarav Sharma | 12-04-2015 | M | Rakesh Sharma | 9830122345 |
| 2 | Su?ir Das | 03-01-2015 | M | Suman Das | 98765?3210 |
| 3 | *(crossed out)* | | | | |
| 4 | Meera Iyer | ?-06-2016 | F | Ravi Iyer | |

### Page 2 · 2 students

| Line | Name | DOB | Sex | Guardian | Phone |
|---|---|---|---|---|---|
| 1 | Kabir Khan | 02-09-2015 | M | Imran Khan | 9874255100 |
| 2 | Tanya Paul | 22-12-2015 | F | Arup Paul | 9831012345 |

**Couldn't read:**
1. P1 line 2: name and phone, "Su?ir", "98765?3210"
2. P1 line 4: birth day

You can reply with fixes and I'll send the block again.

\`\`\`
MSKOOL v1|SPS|5-B|5
pages|3,2
page|line|name|dob|sex|guardian|phone
1|1|Aarav Sharma|12-04-2015|M|Rakesh Sharma|9830122345
1|2|Su?ir Das|03-01-2015|M|Suman Das|98765?3210
1|4|Meera Iyer|?-06-2016|F|Ravi Iyer|
2|1|Kabir Khan|02-09-2015|M|Imran Khan|9874255100
2|2|Tanya Paul|22-12-2015|F|Arup Paul|9831012345
\`\`\``;

describe("mock chatbot replies", () => {
  it("ChatGPT: reads the block, not the tables, and finds no false gaps", () => {
    const { block, rows, replacePages } = paste(chatgpt);
    expect(block.rows).toHaveLength(5);
    expect(missingLines(block)).toEqual([]);
    expect(replacePages).toEqual([1, 2]);
    expect(rows.every((r) => r.values.isNewAdmission === "No")).toBe(true);
    const su = rows.find((r) => r.line === 2 && r.page === 1)!;
    expect(su.unsure.sort()).toEqual(["name", "phone"]);
    expect(readRow(su.values, su.unsure).row).toBeNull();
    const aarav = rows.find((r) => r.values.name === "Aarav Sharma")!;
    expect(readRow(aarav.values).row?.guardian?.phone).toBe("9830122345");
  });

  it("Gemini: a ```text fence, CRLF, spaces around pipes and outer pipes", () => {
    const gemini = [
      "Sure! Here is the data.",
      "",
      "```text",
      "MSKOOL v1 | SPS | 5-B | 2",
      "pages | 2",
      "| page | line | name | dob | sex |",
      "| 1 | 1 | Riya  Sen | 1/2/2015 | F |",
      "| 1 | 2 | Arjun Dey | 05.11.2014 | m |",
      "```",
    ].join("\r\n");
    const { block, rows } = paste(gemini);
    expect(block.marked).toBe(true);
    expect(rows.map((r) => r.values.name)).toEqual(["Riya  Sen", "Arjun Dey"]);
    expect(rows.map((r) => readRow(r.values).row?.dateOfBirth)).toEqual(["2015-02-01", "2014-11-05"]);
  });

  it("Claude: whole class with a section column; an unknown section goes to the fallback and is counted", () => {
    const claude = `\`\`\`
MSKOOL v1|SPS|5|3
pages|3
page|line|section|name|dob|sex
1|1|A|Ishaan Roy|21-09-2015|M
1|2|b|Diya Patel|03-01-2016|F
1|3|D|Rohan Dutta|05-05-2016|M
\`\`\``;
    const { rows, unknownSection } = paste(claude);
    expect(rows.map((r) => r.sectionId)).toEqual([SEC.A, SEC.B, SEC.A]);
    expect(unknownSection).toBe(1);
  });

  it("a line the chatbot counted but skipped becomes a missing-line row on that page only", () => {
    const skipped = `\`\`\`
MSKOOL v1|SPS|5-B|3
pages|4
page|line|name|dob|sex
3|1|A One|01-01-2015|M
3|2|B Two|01-01-2015|F
3|4|D Four|01-01-2015|F
\`\`\``;
    const { rows, replacePages } = paste(skipped);
    const gaps = rows.filter((r) => r.missingLine);
    expect(gaps.map((g) => [g.page, g.line])).toEqual([[3, 3]]);
    expect(replacePages).toEqual([3]);
    expect(gaps[0]!.values.isNewAdmission).toBe("No");
  });

  it("re-sending page 2 alone replaces only page 2", () => {
    const resend = `\`\`\`
MSKOOL v1|SPS|5-B|2
pages|2
page|line|name|dob|sex
2|1|Kabir Khan|02-09-2015|M
2|2|Tanya Paul|22-12-2015|F
\`\`\``;
    const { replacePages, rows } = paste(resend);
    expect(replacePages).toEqual([2]);
    expect(rows.filter((r) => r.missingLine)).toEqual([]);
  });

  it("a plain table (no marker) goes after the draft's rows and replaces nothing", () => {
    const plain = `| Student Name | Father's Name | Date of Birth | Mobile | Gender |
|---|---|---|---|---|
| Nisha Saha | Pradip Saha | 03/06/2013 | 98300 11111 | Girl |
| Rahul Bose | Amit Bose | 16/12/2012 | 98300 22222 | Boy |`;
    const { block, rows, replacePages } = paste(plain, 41);
    expect(block.marked).toBe(false);
    expect(replacePages).toEqual([]);
    expect(rows.map((r) => r.position)).toEqual([42, 43]);
    expect(rows[0]!.values).toMatchObject({ name: "Nisha Saha", guardianName: "Pradip Saha", phone: "98300 11111", gender: "Girl" });
    expect(readRow(rows[1]!.values).row?.gender).toBe("male");
  });

  it("two plain-table pastes don't land on the same positions", () => {
    const plain = `| Name | DOB |\n|--|--|\n| A B | 01-01-2015 |\n| C D | 01-01-2015 |`;
    const first = paste(plain, -1).rows.map((r) => r.position);
    const second = paste(plain, Math.max(...first)).rows.map((r) => r.position);
    expect(second.every((p) => !first.includes(p))).toBe(true);
  });

  it("the whole answer copied twice (chat apps duplicate on long-press copy) reads once", () => {
    const { block } = paste(`${chatgpt}\n\n${chatgpt}`);
    expect(block.rows).toHaveLength(5);
  });

  it("a header in capitals and a value with a stray ⚠ still read", () => {
    const loud = `\`\`\`
MSKOOL v1|SPS|5-B|1
pages|1
PAGE|LINE|NAME|DOB|SEX
1|1|⚠ Mitali Roy|27-04-2013|F
\`\`\``;
    const { rows } = paste(loud);
    expect(rows[0]!.values.name).toBe("Mitali Roy");
  });

  it("an answer with no students is refused", () => {
    expect(parseChatbotAnswer("I can't see any image attached. Could you upload the photos again?")).toBeNull();
  });
});

describe("WhatsApp column (ADR-096)", () => {
  const base = { name: "Aarav Das", dateOfBirth: "01-02-2015", gender: "M", guardianName: "Rakesh Das" };

  it("keeps a second WhatsApp number on the guardian", () => {
    const { row } = readRow({ ...base, phone: "9830122345", whatsappPhone: "+91 91234 56780" });
    expect(row?.guardian?.whatsappPhone).toBe("9123456780");
  });

  it("drops a WhatsApp number that is the phone again", () => {
    const { row } = readRow({ ...base, phone: "9830122345", whatsappPhone: "9830122345" });
    expect(row?.guardian?.whatsappPhone).toBeNull();
  });

  it("takes a sheet's only number, the WhatsApp one, as the phone", () => {
    const { row } = readRow({ ...base, whatsappPhone: "9830122345" });
    expect(row?.guardian?.phone).toBe("9830122345");
    expect(row?.guardian?.whatsappPhone).toBeNull();
  });

  it("maps a 'WhatsApp no' header to the WhatsApp column", () => {
    expect(guessColumns(["Name", "Phone", "WhatsApp no"], [["Aarav", "9830122345", "9123456780"]])).toEqual([
      "name",
      "phone",
      "whatsappPhone",
    ]);
  });
});
