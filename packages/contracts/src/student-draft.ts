/**
 * ADD MANY STUDENTS (ADR-084): the rules both ends share. Plain TypeScript with
 * no imports, so the phone runs it ("@repo/contracts/student-draft") and the
 * server checks and saves with the same reading of every cell.
 *
 * A draft cell is text, exactly as typed or read. `readRow` turns a row's
 * cells into the values an admission needs, or says why it can't.
 */

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

export type DraftFieldKey =
  | "admissionNumber"
  | "name"
  | "dateOfBirth"
  | "gender"
  | "guardianName"
  | "relation"
  | "phone"
  | "whatsappPhone"
  | "admissionDate"
  | "address"
  | "isNewAdmission"
  | "rollNumber"
  | "bloodGroup"
  | "religion"
  | "category"
  | "motherTongue"
  | "aadhaarNumber"
  | "email"
  | "city"
  | "state"
  | "pincode"
  | "medicalConditions"
  | "emergencyContactName"
  | "emergencyContactPhone";

export type DraftFieldKind = "text" | "date" | "gender" | "relation" | "phone" | "yesno" | "blood";

export type DraftField = {
  key: DraftFieldKey;
  label: string;
  /** Short header for the sheet. */
  short: string;
  kind: DraftFieldKind;
  /** Shown in the sheet unless the clerk hides it. The rest are under Columns. */
  core: boolean;
  /** Asked of the chatbot unless ticked off (core) or ticked on (extra). */
  chatbot: boolean;
  /** Column name in the chatbot block. */
  code: string;
};

export const DRAFT_FIELDS: readonly DraftField[] = [
  { key: "name", label: "Name", short: "Name", kind: "text", core: true, chatbot: true, code: "name" },
  { key: "admissionNumber", label: "Admission number", short: "Adm. no", kind: "text", core: true, chatbot: true, code: "adm" },
  { key: "dateOfBirth", label: "Birth date", short: "Birth date", kind: "date", core: true, chatbot: true, code: "dob" },
  { key: "gender", label: "Gender", short: "Gender", kind: "gender", core: true, chatbot: true, code: "sex" },
  { key: "guardianName", label: "Guardian", short: "Guardian", kind: "text", core: true, chatbot: true, code: "guardian" },
  { key: "relation", label: "Relation", short: "Relation", kind: "relation", core: true, chatbot: true, code: "relation" },
  { key: "phone", label: "Phone", short: "Phone", kind: "phone", core: true, chatbot: true, code: "phone" },
  { key: "whatsappPhone", label: "WhatsApp", short: "WhatsApp", kind: "phone", core: false, chatbot: false, code: "whatsapp" },
  { key: "isNewAdmission", label: "New admission", short: "New adm.", kind: "yesno", core: true, chatbot: false, code: "new" },
  { key: "admissionDate", label: "Admission date", short: "Adm. date", kind: "date", core: true, chatbot: true, code: "doa" },
  { key: "address", label: "Address", short: "Address", kind: "text", core: true, chatbot: true, code: "address" },
  { key: "rollNumber", label: "Roll number", short: "Roll", kind: "text", core: false, chatbot: false, code: "roll" },
  { key: "bloodGroup", label: "Blood group", short: "Blood", kind: "blood", core: false, chatbot: false, code: "blood" },
  { key: "religion", label: "Religion", short: "Religion", kind: "text", core: false, chatbot: false, code: "religion" },
  { key: "category", label: "Category", short: "Category", kind: "text", core: false, chatbot: false, code: "category" },
  { key: "motherTongue", label: "Mother tongue", short: "Mother tongue", kind: "text", core: false, chatbot: false, code: "tongue" },
  { key: "aadhaarNumber", label: "Aadhaar", short: "Aadhaar", kind: "text", core: false, chatbot: false, code: "aadhaar" },
  { key: "email", label: "Email", short: "Email", kind: "text", core: false, chatbot: false, code: "email" },
  { key: "city", label: "City", short: "City", kind: "text", core: false, chatbot: false, code: "city" },
  { key: "state", label: "State", short: "State", kind: "text", core: false, chatbot: false, code: "state" },
  { key: "pincode", label: "Pincode", short: "Pincode", kind: "text", core: false, chatbot: false, code: "pin" },
  { key: "medicalConditions", label: "Medical conditions", short: "Medical", kind: "text", core: false, chatbot: false, code: "medical" },
  { key: "emergencyContactName", label: "Emergency contact", short: "Emergency", kind: "text", core: false, chatbot: false, code: "emergency" },
  { key: "emergencyContactPhone", label: "Emergency phone", short: "Em. phone", kind: "phone", core: false, chatbot: false, code: "emphone" },
] as const;

export const DRAFT_FIELD_KEYS = DRAFT_FIELDS.map((f) => f.key) as DraftFieldKey[];

export function draftField(key: DraftFieldKey): DraftField {
  const field = DRAFT_FIELDS.find((f) => f.key === key);
  if (!field) throw new Error(`Unknown draft field ${key}`);
  return field;
}

export type DraftValues = Partial<Record<DraftFieldKey, string>>;

// ---------------------------------------------------------------------------
// Reading one cell
// ---------------------------------------------------------------------------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function validDate(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function fullYear(y: number): number {
  if (y >= 100) return y;
  // Two-digit years on a register are births and admissions: never the future.
  const now = new Date().getUTCFullYear() % 100;
  return y <= now ? 2000 + y : 1900 + y;
}

/**
 * A date as Indian registers write it: day first (12/04/2016, 12-4-16,
 * 12.04.2016, 12 Apr 2016), or ISO. Null when it isn't one.
 */
export function readDate(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/.exec(s);
  if (m) return validDate(fullYear(Number(m[3])), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[\s\-/.]*([a-z]{3})[a-z]*[\s\-/.,]*(\d{2}|\d{4})$/.exec(s);
  if (m) {
    const month = MONTHS.indexOf(m[2]!);
    if (month >= 0) return validDate(fullYear(Number(m[3])), month + 1, Number(m[1]));
  }
  return null;
}

/** Today in India. Saving refuses a birth or admission date after it, so the sheet says so first. */
const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** "12 Apr 2016" for an ISO date. */
export function showDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const month = MONTHS[Number(m[2]) - 1] ?? "";
  return `${m[3]} ${month.charAt(0).toUpperCase()}${month.slice(1)} ${m[1]}`;
}

export type DraftGender = "male" | "female" | "other";

export function readGender(raw: string): DraftGender | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (["m", "male", "boy", "b", "son"].includes(s)) return "male";
  if (["f", "female", "girl", "g", "daughter"].includes(s)) return "female";
  if (["o", "other", "others"].includes(s)) return "other";
  return null;
}

export const GENDER_SHOW: Record<DraftGender, string> = { male: "Boy", female: "Girl", other: "Other" };

export type DraftRelation =
  | "father"
  | "mother"
  | "grandfather"
  | "grandmother"
  | "uncle"
  | "aunt"
  | "brother"
  | "sister"
  | "legal_guardian"
  | "other";

const RELATION_WORDS: Record<string, DraftRelation> = {
  father: "father",
  f: "father",
  papa: "father",
  dad: "father",
  "s/o": "father",
  "d/o": "father",
  mother: "mother",
  m: "mother",
  mom: "mother",
  maa: "mother",
  grandfather: "grandfather",
  "grand father": "grandfather",
  grandmother: "grandmother",
  "grand mother": "grandmother",
  uncle: "uncle",
  aunt: "aunt",
  brother: "brother",
  sister: "sister",
  guardian: "legal_guardian",
  "legal guardian": "legal_guardian",
  other: "other",
};

export function readRelation(raw: string): DraftRelation | null {
  return RELATION_WORDS[raw.trim().toLowerCase()] ?? null;
}

export const RELATION_SHOW: Record<DraftRelation, string> = {
  father: "Father",
  mother: "Mother",
  grandfather: "Grandfather",
  grandmother: "Grandmother",
  uncle: "Uncle",
  aunt: "Aunt",
  brother: "Brother",
  sister: "Sister",
  legal_guardian: "Guardian",
  other: "Other",
};

/** A 10-digit Indian mobile, from "+91 98301-22345", "098301 22345" and the like. */
export function readPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function readYesNo(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (["yes", "y", "new", "true", "1"].includes(s)) return true;
  if (["no", "n", "old", "false", "0", "existing"].includes(s)) return false;
  return null;
}

export type DraftBloodGroup =
  | "a_positive"
  | "a_negative"
  | "b_positive"
  | "b_negative"
  | "o_positive"
  | "o_negative"
  | "ab_positive"
  | "ab_negative";

export function readBloodGroup(raw: string): DraftBloodGroup | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "").replace("ve", "");
  const m = /^(ab|a|b|o)([+-]|pos|neg|positive|negative)$/.exec(s);
  if (!m) return null;
  const sign = m[2] === "+" || m[2]!.startsWith("pos") ? "positive" : "negative";
  return `${m[1]}_${sign}` as DraftBloodGroup;
}

/** Words in normal capitals: "SUMAN  das" → "Suman Das". Spelling is never touched. */
export function tidyName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) => (w === w.toUpperCase() || w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
}

/** "Aarav Kumar Sharma" → first, middle, last. One word has no last name. */
export function splitName(raw: string): { firstName: string; middleName: string | null; lastName: string | null } {
  const words = tidyName(raw).split(" ").filter(Boolean);
  if (words.length === 0) return { firstName: "", middleName: null, lastName: null };
  if (words.length === 1) return { firstName: words[0]!, middleName: null, lastName: null };
  return {
    firstName: words[0]!,
    middleName: words.length > 2 ? words.slice(1, -1).join(" ") : null,
    lastName: words[words.length - 1]!,
  };
}

// ---------------------------------------------------------------------------
// Reading one row
// ---------------------------------------------------------------------------

export type DraftProblemKind =
  | "missing"
  | "unsure"
  | "wrong"
  | "duplicate_in_draft"
  | "already_saved"
  | "in_other_draft"
  | "number_taken"
  | "number_twice"
  | "missing_line"
  | "save_failed";

export type DraftProblem = {
  kind: DraftProblemKind;
  field?: DraftFieldKey;
  /** One line for the clerk. */
  message: string;
  /** Blocks saving the row. Notes (a guardian with no phone) don't. */
  blocks: boolean;
  /** The saved student this row may be (already_saved). */
  studentId?: string;
  /** The other draft row of a possible duplicate. */
  otherRowId?: string;
};

/** What an admission needs from one row, when it can be read. */
export type ReadRow = {
  admissionNumber: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: string;
  gender: DraftGender;
  admissionDate: string | null;
  isNewAdmission: boolean | null;
  rollNumber: string | null;
  guardian: {
    firstName: string;
    lastName: string | null;
    relation: DraftRelation;
    phone: string;
    /** Only when it isn't `phone` (ADR-096). */
    whatsappPhone: string | null;
  } | null;
  extra: {
    addressLine1: string | null;
    bloodGroup: DraftBloodGroup | null;
    religion: string | null;
    category: string | null;
    motherTongue: string | null;
    aadhaarNumber: string | null;
    email: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
    medicalConditions: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
  };
};

function cell(values: DraftValues, key: DraftFieldKey): string {
  return (values[key] ?? "").trim();
}

function textOrNull(values: DraftValues, key: DraftFieldKey, max: number): string | null {
  const v = cell(values, key);
  return v ? v.slice(0, max) : null;
}

/**
 * Reads a row's cells. Problems are this row's own (required, format, the
 * chatbot's `?`); duplicates need the other rows and the register, so the
 * server adds those.
 */
export function readRow(
  values: DraftValues,
  unsure: readonly string[] = [],
): { row: ReadRow | null; problems: DraftProblem[] } {
  const problems: DraftProblem[] = [];
  const need = (field: DraftFieldKey, message: string) =>
    problems.push({ kind: "missing", field, message, blocks: true });
  const wrong = (field: DraftFieldKey, message: string, blocks = true) =>
    problems.push({ kind: "wrong", field, message, blocks });

  for (const key of unsure) {
    if (!DRAFT_FIELD_KEYS.includes(key as DraftFieldKey)) continue;
    const field = draftField(key as DraftFieldKey);
    problems.push({
      kind: "unsure",
      field: field.key,
      message: `${field.label} unclear: "${cell(values, field.key) || "?"}"`,
      blocks: true,
    });
  }

  const name = splitName(cell(values, "name"));
  if (!name.firstName) need("name", "Name missing");
  else if (!name.lastName) need("name", "Last name missing");

  const dobRaw = cell(values, "dateOfBirth");
  const dateOfBirth = readDate(dobRaw);
  if (!dobRaw) need("dateOfBirth", "Birth date missing");
  else if (!dateOfBirth) wrong("dateOfBirth", `Birth date "${dobRaw}" isn't a date`);
  else if (dateOfBirth > todayIst()) wrong("dateOfBirth", "Birth date is in the future. Check the year");

  const genderRaw = cell(values, "gender");
  const gender = readGender(genderRaw);
  if (!genderRaw) need("gender", "Gender missing");
  else if (!gender) wrong("gender", `Gender "${genderRaw}": use Boy or Girl`);

  const doaRaw = cell(values, "admissionDate");
  const admissionDate = doaRaw ? readDate(doaRaw) : null;
  if (doaRaw && !admissionDate) wrong("admissionDate", `Admission date "${doaRaw}" isn't a date`);
  if (admissionDate && admissionDate > todayIst()) wrong("admissionDate", "Admission date is in the future");
  if (dateOfBirth && admissionDate && admissionDate < dateOfBirth) {
    wrong("admissionDate", "Admission date is before the birth date");
  }

  const newRaw = cell(values, "isNewAdmission");
  const isNewAdmission = newRaw ? readYesNo(newRaw) : null;
  if (newRaw && isNewAdmission === null) wrong("isNewAdmission", `New admission "${newRaw}": use Yes or No`);

  const admissionNumber = cell(values, "admissionNumber") || null;
  if (admissionNumber && admissionNumber.length > 50) wrong("admissionNumber", "Admission number is too long");

  // The guardian: added only with a name and a phone. Anything less is a note.
  const guardianRaw = cell(values, "guardianName");
  const whatsappRaw = cell(values, "whatsappPhone");
  const whatsapp = whatsappRaw ? readPhone(whatsappRaw) : null;
  if (whatsappRaw && !whatsapp) wrong("whatsappPhone", `WhatsApp "${whatsappRaw}" isn't 10 digits`);
  // A sheet whose only number is the WhatsApp one: that is the phone too.
  const phoneRaw = cell(values, "phone") || whatsappRaw;
  const phone = phoneRaw ? readPhone(phoneRaw) : null;
  if (phoneRaw && !phone && phoneRaw !== whatsappRaw) {
    const digits = phoneRaw.replace(/\D/g, "").length;
    wrong("phone", `Phone has ${digits} digit${digits === 1 ? "" : "s"}: ${phoneRaw}`);
  }
  const relationRaw = cell(values, "relation");
  const relation = relationRaw ? readRelation(relationRaw) : null;
  if (relationRaw && !relation) wrong("relation", `Relation "${relationRaw}" isn't one we know`);
  let guardian: ReadRow["guardian"] = null;
  if (guardianRaw && phone) {
    const g = splitName(guardianRaw);
    guardian = {
      firstName: g.middleName ? `${g.firstName} ${g.middleName}` : g.firstName,
      lastName: g.lastName,
      relation: relation ?? "father",
      phone,
      whatsappPhone: whatsapp && whatsapp !== phone ? whatsapp : null,
    };
  } else if (guardianRaw && !phoneRaw) {
    problems.push({
      kind: "missing",
      field: "phone",
      message: "No phone: saved without a guardian",
      blocks: false,
    });
  } else if (!guardianRaw && phone) {
    problems.push({
      kind: "missing",
      field: "guardianName",
      message: "Phone without a guardian name: saved without a guardian",
      blocks: false,
    });
  }

  const bloodRaw = cell(values, "bloodGroup");
  const bloodGroup = bloodRaw ? readBloodGroup(bloodRaw) : null;
  if (bloodRaw && !bloodGroup) wrong("bloodGroup", `Blood group "${bloodRaw}" isn't one we know`);

  const emPhoneRaw = cell(values, "emergencyContactPhone");
  const emPhone = emPhoneRaw ? readPhone(emPhoneRaw) : null;
  if (emPhoneRaw && !emPhone) wrong("emergencyContactPhone", `Emergency phone "${emPhoneRaw}" isn't 10 digits`);

  const aadhaarRaw = cell(values, "aadhaarNumber").replace(/\s/g, "");
  if (aadhaarRaw && !/^\d{12}$/.test(aadhaarRaw)) wrong("aadhaarNumber", "Aadhaar isn't 12 digits");
  const emailRaw = cell(values, "email");
  if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) wrong("email", `Email "${emailRaw}" isn't an email`);

  const blocked = problems.some((p) => p.blocks);
  if (blocked || !dateOfBirth || !gender || !name.lastName) return { row: null, problems };

  return {
    row: {
      admissionNumber,
      firstName: name.firstName.slice(0, 100),
      middleName: name.middleName?.slice(0, 100) ?? null,
      lastName: name.lastName.slice(0, 100),
      dateOfBirth,
      gender,
      admissionDate,
      isNewAdmission,
      rollNumber: textOrNull(values, "rollNumber", 20),
      guardian,
      extra: {
        addressLine1: textOrNull(values, "address", 255),
        bloodGroup,
        religion: textOrNull(values, "religion", 100),
        category: textOrNull(values, "category", 50),
        motherTongue: textOrNull(values, "motherTongue", 100),
        aadhaarNumber: aadhaarRaw || null,
        email: emailRaw || null,
        city: textOrNull(values, "city", 100),
        state: textOrNull(values, "state", 100),
        pincode: textOrNull(values, "pincode", 10),
        medicalConditions: textOrNull(values, "medicalConditions", 2000),
        emergencyContactName: textOrNull(values, "emergencyContactName", 255),
        emergencyContactPhone: emPhone,
      },
    },
    problems,
  };
}

/** The key two rows are "the same child" by: name and birth date, as read. */
export function sameChildKey(values: DraftValues): string | null {
  const name = splitName(cell(values, "name"));
  const dob = readDate(cell(values, "dateOfBirth"));
  if (!name.firstName || !name.lastName || !dob) return null;
  return `${name.firstName.toLowerCase()}|${name.lastName.toLowerCase()}|${dob}`;
}

// ---------------------------------------------------------------------------
// The chatbot: the question we write, the block we read back
// ---------------------------------------------------------------------------

export type ChatbotQuestionInput = {
  schoolName: string;
  schoolCode: string;
  className: string;
  /** Null: the whole class, the register says the section. */
  sectionName: string | null;
  sectionNames: string[];
  session: string;
  fields: DraftFieldKey[];
};

export const MARKER = "MSKOOL v1";

/** The question the clerk sends with the photos. */
export function chatbotQuestion(q: ChatbotQuestionInput): string {
  const cols = ["page", "line", ...(q.sectionName ? [] : ["section"]), ...q.fields.map((k) => draftField(k).code)];
  const klass = /^class\b/i.test(q.className) ? q.className : `Class ${q.className}`;
  const where = q.sectionName ? `${klass}, section ${q.sectionName}` : `${klass} (sections ${q.sectionNames.join(", ")})`;
  const colHelp = q.fields
    .map((k) => {
      const f = draftField(k);
      const hint =
        f.kind === "date"
          ? "DD-MM-YYYY"
          : f.kind === "gender"
            ? "M or F, only if the page shows it"
            : f.kind === "relation"
              ? "Father, Mother or Guardian"
              : f.kind === "phone"
                ? "10 digits"
                : "as written";
      return `- ${f.code}: ${f.label} (${hint})`;
    })
    .join("\n");
  return [
    `I'm entering students into mskool, our school app, for ${q.schoolName}: ${where}, session ${q.session}.`,
    `The photos I'm sending are pages of our paper register. Please read every student on every page.`,
    `If the photos aren't attached to this message, reply only "Please send the register photos." and wait for them.`,
    ``,
    `Rules:`,
    `1. Number the pages in the order I sent them. Number every line on each page from 1, including crossed-out lines.`,
    `2. Never guess. If a letter, digit or value is unclear, write ? in its place (for example Su?ir or ?-06-2016).`,
    `3. Fix only capitals (Suman Das, not SUMAN DAS) and phone format (10 digits). Never change a spelling.`,
    `4. Leave a value empty if the page doesn't have it. Skip crossed-out students but count their line.`,
    `5. Don't use the | character inside a value.`,
    ``,
    `Columns:`,
    colHelp,
    ``,
    `Answer in three parts:`,
    `A. For each page, a heading "Page N · X students" and a normal table to check against the paper.`,
    `B. A short numbered list of anything you couldn't read, like "P1 line 3: guardian, Su?ir". Say I can reply with fixes.`,
    `C. At the very end, ONE code block with nothing else in it:`,
    "```",
    `${MARKER}|${q.schoolCode}|${q.className}${q.sectionName ? `-${q.sectionName}` : ""}|<total students>`,
    `pages|<students on page 1>,<students on page 2>,...`,
    cols.join("|"),
    `<one line per student, values in that order, split by |>`,
    "```",
    `If I reply with fixes, send the whole code block again.`,
  ].join("\n");
}

export type ParsedBlock = {
  /** False when no MSKOOL marker was found and a plain table was read instead. */
  marked: boolean;
  schoolCode: string | null;
  classSection: string | null;
  total: number | null;
  /** What the chatbot said each page holds (index 0 = page 1). */
  pageCounts: number[];
  rows: { page: number | null; line: number | null; section: string | null; values: DraftValues; unsure: DraftFieldKey[] }[];
};

function splitCells(line: string): string[] {
  let l = line.trim();
  if (l.startsWith("|")) l = l.slice(1);
  if (l.endsWith("|")) l = l.slice(0, -1);
  return l.split("|").map((c) => c.trim());
}

const CODE_TO_KEY: Record<string, DraftFieldKey | "page" | "line" | "section"> = Object.fromEntries([
  ["page", "page"],
  ["p", "page"],
  ["line", "line"],
  ["ln", "line"],
  ["sl", "line"],
  ["section", "section"],
  ["sec", "section"],
  ...DRAFT_FIELDS.map((f) => [f.code, f.key]),
  ...DRAFT_FIELDS.map((f) => [f.label.toLowerCase(), f.key]),
  ["student", "name"],
  ["student name", "name"],
  ["birth date", "dateOfBirth"],
  ["date of birth", "dateOfBirth"],
  ["gender", "gender"],
  ["adm no", "admissionNumber"],
  ["admission no", "admissionNumber"],
  ["father", "guardianName"],
  ["father name", "guardianName"],
  ["father's name", "guardianName"],
  ["mobile", "phone"],
]);

/**
 * Reads the chatbot's answer: the MSKOOL block if there is one (also when
 * the whole answer was copied), else the first table that names a student
 * column. Null when nothing in it looks like students.
 */
export function parseChatbotAnswer(text: string): ParsedBlock | null {
  const lines = text.replace(/\r/g, "").split("\n");
  const markerAt = lines.findIndex((l) => l.trim().toUpperCase().startsWith(MARKER.toUpperCase()));
  let marked = false;
  let schoolCode: string | null = null;
  let classSection: string | null = null;
  let total: number | null = null;
  let pageCounts: number[] = [];
  let start = 0;

  if (markerAt >= 0) {
    marked = true;
    const m = splitCells(lines[markerAt]!);
    schoolCode = m[1] || null;
    classSection = m[2] || null;
    total = m[3] && /^\d+$/.test(m[3]) ? Number(m[3]) : null;
    start = markerAt + 1;
  }

  // The header: the first line from `start` with a column we know.
  let header: (DraftFieldKey | "page" | "line" | "section" | null)[] | null = null;
  let i = start;
  for (; i < lines.length; i += 1) {
    const raw = lines[i]!.trim();
    if (!raw || raw.startsWith("```")) continue;
    const cells = splitCells(raw);
    if (cells[0]?.toLowerCase() === "pages") {
      pageCounts = (cells[1] ?? "")
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n));
      continue;
    }
    const keys = cells.map((c) => CODE_TO_KEY[c.toLowerCase().replace(/\.$/, "")] ?? null);
    if (keys.includes("name")) {
      header = keys;
      i += 1;
      break;
    }
  }
  if (!header) return null;

  const rows: ParsedBlock["rows"] = [];
  for (; i < lines.length; i += 1) {
    const raw = lines[i]!.trim();
    if (raw.startsWith("```")) {
      if (marked) break;
      continue;
    }
    if (!raw) {
      if (!marked && rows.length > 0) break;
      continue;
    }
    if (/^\|?\s*:?-{2,}/.test(raw)) continue; // markdown separator row
    if (!raw.includes("|")) {
      if (marked) break;
      continue;
    }
    const cells = splitCells(raw);
    let page: number | null = null;
    let line: number | null = null;
    let section: string | null = null;
    const values: DraftValues = {};
    const unsure: DraftFieldKey[] = [];
    header.forEach((key, at) => {
      const v = (cells[at] ?? "").replace(/^⚠\s*/, "").trim();
      if (!key) return;
      if (key === "page") page = /^\d+$/.test(v) ? Number(v) : null;
      else if (key === "line") line = /^\d+$/.test(v) ? Number(v) : null;
      else if (key === "section") section = v || null;
      else {
        if (v.includes("?")) unsure.push(key);
        if (v) values[key] = v;
      }
    });
    if (Object.keys(values).length === 0) continue;
    rows.push({ page, line, section, values, unsure });
  }
  if (rows.length === 0) return null;
  return { marked, schoolCode, classSection, total, pageCounts, rows };
}

/**
 * Lines the chatbot counted on a page but did not send. Only when every row
 * has a line number; returns page and line for each gap.
 *
 * `pages|5,3` counts the pages in the order they were sent, not by their
 * page numbers: the first count belongs to the lowest page number in the
 * rows, and so on. A count with no page in the rows is ignored, so a gap is
 * never made on a page the answer doesn't mention (a re-sent page 10 must
 * not empty page 1).
 */
export function missingLines(block: ParsedBlock): { page: number; line: number }[] {
  const out: { page: number; line: number }[] = [];
  const pages = [...new Set(block.rows.map((r) => r.page ?? 1))].sort((a, b) => a - b);
  block.pageCounts.forEach((count, at) => {
    const page = pages[at];
    if (page === undefined) return;
    const onPage = block.rows.filter((r) => (r.page ?? 1) === page);
    if (onPage.length >= count) return;
    if (onPage.some((r) => r.line === null)) return;
    const seen = new Set(onPage.map((r) => r.line));
    const top = Math.max(count, ...onPage.map((r) => r.line ?? 0));
    for (let line = 1; line <= top && out.filter((g) => g.page === page).length < count - onPage.length; line += 1) {
      if (!seen.has(line)) out.push({ page, line });
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// Excel (ADR-084, mockups D3/D4)
// ---------------------------------------------------------------------------

/** A column a file can fill: one of ours, or the section name. */
export type ExcelTarget = DraftFieldKey | "section";

/** The hidden cell that marks our own template: `MSKOOL v1|classId|sectionId`. */
export const EXCEL_MARKER = "MSKOOL v1";

/** The example row in our template; a returned file still holding it skips it. */
export const EXCEL_EXAMPLE_NAME = "Example: Aarav Sharma";

/** Our template's columns, in order: the section first when the file is for the whole class. */
export function excelColumns(wholeClass: boolean): { target: ExcelTarget; header: string }[] {
  return [
    ...(wholeClass ? [{ target: "section" as const, header: "Section" }] : []),
    ...DRAFT_FIELDS.map((f) => ({ target: f.key as ExcelTarget, header: f.label })),
  ];
}

/** Headers other programs use, lower-cased with punctuation dropped. */
const HEADER_WORDS: Record<string, ExcelTarget> = {
  section: "section",
  sec: "section",
  div: "section",
  division: "section",
  name: "name",
  student: "name",
  "student name": "name",
  "name of student": "name",
  "name of the student": "name",
  "pupil name": "name",
  "adm no": "admissionNumber",
  "admn no": "admissionNumber",
  "admission no": "admissionNumber",
  "admission number": "admissionNumber",
  "adm number": "admissionNumber",
  "reg no": "admissionNumber",
  "registration no": "admissionNumber",
  "sr no": "admissionNumber",
  "scholar no": "admissionNumber",
  dob: "dateOfBirth",
  "date of birth": "dateOfBirth",
  "birth date": "dateOfBirth",
  birthday: "dateOfBirth",
  gender: "gender",
  sex: "gender",
  "m f": "gender",
  guardian: "guardianName",
  "guardian name": "guardianName",
  father: "guardianName",
  "father name": "guardianName",
  "fathers name": "guardianName",
  "father s name": "guardianName",
  "parent name": "guardianName",
  relation: "relation",
  relationship: "relation",
  phone: "phone",
  mobile: "phone",
  "mobile no": "phone",
  "mobile number": "phone",
  "phone no": "phone",
  "contact no": "phone",
  contact: "phone",
  "whatsapp no": "whatsappPhone",
  "whatsapp number": "whatsappPhone",
  whatsapp: "whatsappPhone",
  "whatsapp mobile": "whatsappPhone",
  "new admission": "isNewAdmission",
  new: "isNewAdmission",
  doa: "admissionDate",
  "date of admission": "admissionDate",
  "admission date": "admissionDate",
  "adm date": "admissionDate",
  address: "address",
  "home address": "address",
  "permanent address": "address",
  "roll no": "rollNumber",
  roll: "rollNumber",
  "roll number": "rollNumber",
  "blood group": "bloodGroup",
  blood: "bloodGroup",
  religion: "religion",
  category: "category",
  caste: "category",
  "mother tongue": "motherTongue",
  aadhaar: "aadhaarNumber",
  aadhar: "aadhaarNumber",
  "aadhaar no": "aadhaarNumber",
  "aadhar no": "aadhaarNumber",
  "aadhaar number": "aadhaarNumber",
  "uid no": "aadhaarNumber",
  email: "email",
  "email id": "email",
  city: "city",
  town: "city",
  state: "state",
  pincode: "pincode",
  "pin code": "pincode",
  pin: "pincode",
  medical: "medicalConditions",
  "medical conditions": "medicalConditions",
  "emergency contact": "emergencyContactName",
  "emergency phone": "emergencyContactPhone",
};
for (const f of DRAFT_FIELDS) {
  HEADER_WORDS[f.label.toLowerCase()] ??= f.key;
  HEADER_WORDS[f.short.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()] ??= f.key;
}

const WEAK_HEADERS = new Set(["sr no", "s no", "sl no"]);

/** "Student's Name:" → "students name". */
export function plainHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Our best guess for a column of someone else's file, from its header and
 * then its first values. Null: skip it. Each of ours is used once; the
 * first column that claims it wins.
 */
export function guessColumns(headers: string[], samples: string[][]): (ExcelTarget | null)[] {
  const used = new Set<ExcelTarget>();
  const take = (t: ExcelTarget | null) => {
    if (!t || used.has(t)) return null;
    used.add(t);
    return t;
  };
  const byHeader = headers.map((h) => {
    const p = plainHeader(h);
    return HEADER_WORDS[p] ?? HEADER_WORDS[p.replace(/ s /g, " ").replace(/s$/, "")] ?? null;
  });
  // Plain headers first; a weak one ("Sr No" is usually a serial) only gets
  // what no plain header claimed.
  const weak = headers.map((h) => WEAK_HEADERS.has(plainHeader(h)));
  const out: (ExcelTarget | null)[] = byHeader.map((t, i) => (weak[i] ? null : take(t)));
  byHeader.forEach((t, i) => {
    if (weak[i]) out[i] = take(t);
  });
  // Columns the headers didn't place: look at what is in them.
  return out.map((t, i) => {
    if (t || byHeader[i]) return t;
    const vals = (samples[i] ?? []).filter((v) => v.trim());
    if (vals.length === 0) return null;
    const all = (ok: (v: string) => boolean) => vals.every(ok);
    if (all((v) => readPhone(v) !== null)) return take("phone");
    if (all((v) => readGender(v) !== null)) return take("gender");
    if (all((v) => readDate(v) !== null)) return take(used.has("dateOfBirth") ? "admissionDate" : "dateOfBirth");
    return null;
  });
}

const CLASS_HEADERS = new Set(["class", "std", "standard", "grade", "class name", "present class", "current class", "class sec", "class section", "std sec", "class div"]);
const CLASS_NUMERALS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
const CLASS_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const CLASS_BEFORE_ONE: Record<string, string> = { nursery: "nursery", nur: "nursery", lkg: "lkg", "lowerkg": "lkg", ukg: "ukg", "upperkg": "ukg" };

/**
 * Which class a cell means: "II", "2", "Class 2", "2nd", "II-B" and "2 B" are
 * all 2. Null when it isn't plain (a school's own name for a class), and then
 * nobody should act on it.
 */
export function readClassName(raw: string): string | null {
  const x = raw
    .toLowerCase()
    .replace(/\b(class|cls|std|standard|grade|section|sec)\b/g, " ")
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1")
    .replace(/[^a-z0-9]+/g, "");
  if (CLASS_BEFORE_ONE[x]) return CLASS_BEFORE_ONE[x];
  const digits = /^(\d{1,2})[a-z]*$/.exec(x);
  if (digits) return String(Number(digits[1]));
  const word = CLASS_WORDS.indexOf(x);
  if (word >= 0) return String(word + 1);
  const roman = /^([ivx]+)[a-h]?$/.exec(x);
  const at = roman ? CLASS_NUMERALS.indexOf(roman[1]!) : -1;
  return at >= 0 ? String(at + 1) : null;
}

/**
 * Rows of a copied list whose own Class column says a different class than the
 * sheet they are being put on: a whole-school list, or the wrong class opened.
 * In the wrong class they would be charged its fees. `names` are as written.
 */
export function otherClassRows(headers: readonly string[], rows: readonly (readonly string[])[], className: string): { rows: Set<number>; names: string[] } {
  const none = { rows: new Set<number>(), names: [] as string[] };
  const at = headers.findIndex((h) => CLASS_HEADERS.has(plainHeader(h)));
  const mine = readClassName(className);
  if (at < 0 || !mine) return none;
  const names = new Set<string>();
  rows.forEach((r, i) => {
    const raw = (r[at] ?? "").trim();
    const theirs = raw ? readClassName(raw) : null;
    if (!theirs || theirs === mine) return;
    none.rows.add(i);
    names.add(raw);
  });
  return { rows: none.rows, names: [...names] };
}
