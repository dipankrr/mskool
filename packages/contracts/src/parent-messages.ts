/**
 * WHAT STAFF WHATSAPP TO PARENTS (ADR-102). One list of messages for web and
 * phone, in the language the branch picked, in the branch's own words when it
 * has saved some. No imports, so web, phone and server all run it
 * ("@repo/contracts/parent-messages").
 *
 * A template is plain text with named fill-ins: "{child}'s fees of {amount}".
 * Two rules keep a message readable whatever the school wrote:
 *   - a line whose OPTIONAL fill-in has nothing to say is left out whole
 *     ("Due since {since}." when there is no date);
 *   - "{parent}" with no name on record goes, along with the space before it.
 */

export const PARENT_LANGUAGES = ["en", "bn"] as const;
export type ParentLanguage = (typeof PARENT_LANGUAGES)[number];

export const PARENT_MESSAGE_MAX = 700;

type Both = Record<ParentLanguage, string>;
export type ParentMessageFill = {
  name: string;
  about: Both;
  /** The fill-in may be empty; its line is then left out. */
  optional?: true;
  /** A message without it would be useless, so a save is refused. */
  required?: true;
};
export type ParentMessageDef = {
  name: Both;
  about: Both;
  fills: readonly ParentMessageFill[];
  text: Both;
};

const parent: ParentMessageFill = { name: "parent", about: { en: "Parent's name", bn: "অভিভাবকের নাম" } };
const child: ParentMessageFill = { name: "child", about: { en: "Student's name", bn: "স্টুডেন্টের নাম" } };
const school: ParentMessageFill = { name: "school", about: { en: "Branch name", bn: "ব্রাঞ্চের নাম" } };
const phone: ParentMessageFill = { name: "phone", about: { en: "Phone they sign in with", bn: "যে ফোন নম্বরে সাইন ইন" } };
const code: ParentMessageFill = { name: "code", about: { en: "Joining code", bn: "জয়েনিং কোড" }, required: true };
const until: ParentMessageFill = { name: "until", about: { en: "Code works till", bn: "কোড কবে পর্যন্ত চলবে" } };

export const PARENT_MESSAGES = {
  dues: {
    name: { en: "Fees due", bn: "ফি বাকি" },
    about: { en: "Reminder to a family that owes fees", bn: "যাদের ফি বাকি, তাদের মনে করানো" },
    fills: [
      parent,
      child,
      school,
      { name: "amount", about: { en: "Amount due now", bn: "এখন কত বাকি" } },
      { name: "since", about: { en: "Due since", bn: "কবে থেকে বাকি" }, optional: true },
    ],
    text: {
      en: "Namaste {parent},\nA reminder from {school}: {child}'s fees of {amount} are due.\nDue since {since}.\nPlease pay at the school office, or tell us if you have already paid.\nThank you.",
      bn: "নমস্কার {parent},\n{school} থেকে মনে করিয়ে দিচ্ছি: {child}-এর {amount} ফি বাকি আছে।\nবাকি {since} থেকে।\nস্কুল অফিসে জমা দিয়ে দিন, আগেই দিয়ে থাকলে আমাদের জানান।\nধন্যবাদ।",
    },
  },
  receipt: {
    name: { en: "Fees received", bn: "ফি জমা" },
    about: { en: "After a payment, with the receipt number", bn: "ফি জমার পরে, রসিদ নম্বর সহ" },
    fills: [
      parent,
      child,
      school,
      { name: "amount", about: { en: "Amount paid", bn: "কত জমা" } },
      { name: "receipt", about: { en: "Receipt number", bn: "রসিদ নম্বর" } },
      { name: "date", about: { en: "Payment date", bn: "জমার তারিখ" } },
      { name: "balance", about: { en: "Still due", bn: "আর কত বাকি" }, optional: true },
    ],
    text: {
      en: "Namaste {parent},\n{school} has received {amount} for {child} on {date}. Receipt no. {receipt}.\nStill due: {balance}.\nThank you.",
      bn: "নমস্কার {parent},\n{child}-এর {amount} ফি {date} জমা পেয়েছি। রসিদ নং {receipt}।\nএখনও বাকি: {balance}।\nধন্যবাদ, {school}।",
    },
  },
  absent: {
    name: { en: "Absent", bn: "অনুপস্থিত" },
    about: { en: "Asks why the child did not come", bn: "কেন আসেনি জানতে চাওয়া" },
    fills: [
      parent,
      child,
      school,
      { name: "date", about: { en: "The day", bn: "কোন দিন" } },
      { name: "days", about: { en: "Days in a row, when more than one", bn: "পরপর কত দিন, একদিনের বেশি হলে" }, optional: true },
    ],
    text: {
      en: "Namaste {parent},\n{child} was marked absent at {school} on {date}.\nAbsent {days} days in a row.\nPlease let the class teacher know the reason.\nThank you.",
      bn: "নমস্কার {parent},\n{child} {date} {school}-এ আসেনি।\nপরপর {days} দিন আসেনি।\nকারণটা ক্লাস টিচারকে জানিয়ে দেবেন।\nধন্যবাদ।",
    },
  },
  low_attendance: {
    name: { en: "Low attendance", bn: "কম হাজিরা" },
    about: { en: "When a student has missed many days", bn: "স্টুডেন্ট অনেক দিন না এলে" },
    fills: [
      parent,
      child,
      school,
      { name: "came", about: { en: "Days came, of days marked", bn: "কত দিনের মধ্যে কত দিন" } },
      { name: "percent", about: { en: "The same in percent", bn: "শতাংশে" } },
    ],
    text: {
      en: "Namaste {parent},\n{child} has come to {school} on {came} days so far this session ({percent}).\nPlease send {child} to school regularly, or tell us if there is a problem.\nThank you.",
      bn: "নমস্কার {parent},\n{school}-এ এই সেশনে {child} এখন পর্যন্ত {came} দিন এসেছে ({percent})।\nরোজ স্কুলে পাঠানোর চেষ্টা করবেন, কোনও অসুবিধা থাকলে আমাদের জানান।\nধন্যবাদ।",
    },
  },
  homework: {
    name: { en: "Homework not finished", bn: "হোমওয়ার্ক শেষ হয়নি" },
    about: { en: "After homework is checked", bn: "হোমওয়ার্ক দেখার পরে" },
    fills: [
      parent,
      child,
      school,
      { name: "homework", about: { en: "Homework title", bn: "হোমওয়ার্কের নাম" } },
      { name: "subject", about: { en: "Subject", bn: "সাবজেক্ট" } },
    ],
    text: {
      en: "Namaste {parent},\n{child} has not finished the {subject} homework: {homework}.\nPlease see that it is done and shown to the teacher.\nThank you, {school}.",
      bn: "নমস্কার {parent},\n{child} {subject}-এর হোমওয়ার্ক শেষ করেনি: {homework}।\nশেষ করে টিচারকে দেখাতে বলবেন।\nধন্যবাদ, {school}।",
    },
  },
  result: {
    name: { en: "Result", bn: "রেজাল্ট" },
    about: { en: "Once the result is published", bn: "রেজাল্ট বেরোনোর পরে" },
    fills: [
      parent,
      child,
      school,
      { name: "exam", about: { en: "Exam or term", bn: "পরীক্ষা বা টার্ম" } },
      { name: "marks", about: { en: "Total marks and percent", bn: "মোট নম্বর আর শতাংশ" }, optional: true },
      { name: "grade", about: { en: "Grade", bn: "গ্রেড" }, optional: true },
    ],
    text: {
      en: "Namaste {parent},\n{child}'s result for {exam} is out.\nMarks: {marks}\nGrade: {grade}\nPlease ask the class teacher if you have any question.\nThank you, {school}.",
      bn: "নমস্কার {parent},\n{child}-এর {exam} রেজাল্ট বেরিয়েছে।\nনম্বর: {marks}\nগ্রেড: {grade}\nকিছু জানার থাকলে ক্লাস টিচারকে বলবেন।\nধন্যবাদ, {school}।",
    },
  },
  admission: {
    name: { en: "Admission done", bn: "ভর্তি হয়েছে" },
    about: { en: "Welcome, with the admission number", bn: "স্বাগত, ভর্তি নম্বর সহ" },
    fills: [
      parent,
      child,
      school,
      { name: "admission_no", about: { en: "Admission number", bn: "ভর্তি নম্বর" } },
      { name: "class", about: { en: "Class and section", bn: "ক্লাস ও সেকশন" }, optional: true },
    ],
    text: {
      en: "Namaste {parent},\nWelcome to {school}! {child} is now admitted.\nAdmission no: {admission_no}\nClass: {class}\nPlease keep the admission number, you will need it for fees and other school work.\nThank you.",
      bn: "নমস্কার {parent},\n{school}-এ স্বাগত! {child}-এর ভর্তি হয়ে গেছে।\nভর্তি নং: {admission_no}\nক্লাস: {class}\nভর্তি নম্বরটা রেখে দেবেন, ফি আর স্কুলের অন্য কাজে লাগবে।\nধন্যবাদ।",
    },
  },
  family_code: {
    name: { en: "Family app code", bn: "ফ্যামিলি অ্যাপের কোড" },
    about: { en: "The joining code for the family app", bn: "ফ্যামিলি অ্যাপে ঢোকার জয়েনিং কোড" },
    fills: [parent, child, school, phone, code, until],
    text: {
      en: "Namaste {parent},\n{school} has added you to the family app for {child}: homework, results, fees and attendance.\n1. Install the app and tap Student / Parent\n2. Enter your phone {phone}\n3. Enter the code {code}\nThe code works once, till {until}.",
      bn: "নমস্কার {parent},\n{school} আপনাকে {child}-এর ফ্যামিলি অ্যাপে যুক্ত করেছে: হোমওয়ার্ক, রেজাল্ট, ফি আর হাজিরা।\n1. অ্যাপ ইনস্টল করে Student / Parent টিপুন\n2. ফোন নম্বর {phone} দিন\n3. কোড {code} দিন\nকোড একবারই চলবে, {until} পর্যন্ত।",
    },
  },
  family_code_reset: {
    name: { en: "New password code", bn: "নতুন পাসওয়ার্ডের কোড" },
    about: { en: "When a parent forgot their password", bn: "অভিভাবক পাসওয়ার্ড ভুলে গেলে" },
    fills: [parent, child, school, phone, code, until],
    text: {
      en: "Namaste {parent},\nHere is your code to set a new password on the {school} family app.\nOpen the app, tap Student / Parent, enter {phone}, then tap \"Forgot password?\".\nCode: {code} (works once, till {until}).",
      bn: "নমস্কার {parent},\n{school}-এর ফ্যামিলি অ্যাপে নতুন পাসওয়ার্ড সেট করার কোড।\nঅ্যাপ খুলে Student / Parent টিপুন, {phone} দিন, তারপর \"Forgot password?\" টিপুন।\nকোড: {code} (একবারই চলবে, {until} পর্যন্ত)।",
    },
  },
  enquiry: {
    name: { en: "Admission enquiry", bn: "ভর্তির খোঁজ" },
    about: { en: "Reply to an enquiry from the website", bn: "ওয়েবসাইটে যারা খোঁজ নিয়েছেন, তাদের উত্তর" },
    fills: [parent, school],
    text: {
      en: "Namaste {parent},\nThis is {school}. You asked about admission on our website.",
      bn: "নমস্কার {parent},\n{school} থেকে বলছি। আপনি আমাদের ওয়েবসাইটে ভর্তির খোঁজ নিয়েছিলেন।",
    },
  },
  hello: {
    name: { en: "Any other message", bn: "অন্য যেকোনও মেসেজ" },
    about: { en: "Just the opening; the staff member types the rest", bn: "শুধু শুরুটা, বাকিটা স্টাফ লিখবেন" },
    fills: [parent, child, school],
    text: {
      en: "Namaste {parent},\nThis is {school}, about {child}.",
      bn: "নমস্কার {parent},\n{school} থেকে বলছি, {child}-এর ব্যাপারে।",
    },
  },
} as const satisfies Record<string, ParentMessageDef>;

export type ParentMessageKind = keyof typeof PARENT_MESSAGES;
export const PARENT_MESSAGE_KINDS = Object.keys(PARENT_MESSAGES) as [ParentMessageKind, ...ParentMessageKind[]];
export const parentMessageDef = (kind: ParentMessageKind): ParentMessageDef => PARENT_MESSAGES[kind];

/** What the server answers: the branch's language and the texts it changed. */
export type ParentMessageSettings = {
  language: ParentLanguage;
  own: readonly { kind: ParentMessageKind; language: ParentLanguage; body: string }[];
};

const FILL = /\{([a-z_]+)\}/g;

export type DaysMarked = { attended: number; marked: number };

/** Whether a low attendance message is true to send: came on under `below` percent of the days marked. */
export const isLowAttendance = (days: DaysMarked | null | undefined, below = 75): days is DaysMarked =>
  Boolean(days && days.marked > 0 && (days.attended / days.marked) * 100 < below);

const daysOf = (language: ParentLanguage, attended: number, marked: number) =>
  language === "bn" ? `${marked} দিনের মধ্যে ${attended}` : `${attended} of ${marked}`;

/** The template a branch uses now: its own words, else the built-in ones. */
export function parentTemplate(settings: ParentMessageSettings, kind: ParentMessageKind, language = settings.language): string {
  return settings.own.find((o) => o.kind === kind && o.language === language)?.body ?? parentMessageDef(kind).text[language];
}

export type TemplateProblem =
  | { kind: "empty" }
  | { kind: "long"; max: number }
  | { kind: "unknown"; name: string }
  | { kind: "braces" }
  | { kind: "missing"; name: string };

/** The first thing wrong with a template, or null. The editor and the server ask the same question. */
export function parentTemplateProblem(kind: ParentMessageKind, body: string): TemplateProblem | null {
  const text = body.trim();
  const { fills } = parentMessageDef(kind);
  if (!text) return { kind: "empty" };
  if (text.length > PARENT_MESSAGE_MAX) return { kind: "long", max: PARENT_MESSAGE_MAX };
  const used = new Set([...text.matchAll(FILL)].map((m) => m[1]!));
  for (const name of used) if (!fills.some((f) => f.name === name)) return { kind: "unknown", name };
  if (/[{}]/.test(text.replace(FILL, ""))) return { kind: "braces" };
  const missing = fills.find((f) => f.required && !used.has(f.name));
  return missing ? { kind: "missing", name: missing.name } : null;
}

/** Puts the values in, once each: a homework titled "{child}" stays as typed. */
export function fillParentTemplate(kind: ParentMessageKind, template: string, values: Record<string, string | null>): string {
  const optional = new Set(parentMessageDef(kind).fills.filter((f) => f.optional).map((f) => f.name));
  return template
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => ![...line.matchAll(FILL)].some((m) => optional.has(m[1]!) && !values[m[1]!]))
    .map((line) =>
      line.replace(/( ?)\{([a-z_]+)\}/g, (_, space: string, name: string) => (values[name] ? space + values[name] : name === "parent" ? "" : space)),
    )
    .join("\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Values, written the way a parent reads them
// ---------------------------------------------------------------------------

const MONTHS: Record<ParentLanguage, readonly string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  bn: ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"],
};

/** The calendar day in India for a moment in time. */
const indiaDay = (at: Date) => new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/**
 * "25 December", with the year when it is not this one. Takes a calendar date
 * or a timestamp. Months are written here rather than by Intl, which on some
 * phones has no Bangla.
 */
export function parentDate(iso: string, language: ParentLanguage, now: Date = new Date()): string {
  const day = iso.length > 10 ? indiaDay(new Date(iso)) : iso;
  const [y, m, d] = day.split("-");
  const text = `${Number(d)} ${MONTHS[language][Number(m) - 1]}`;
  return y === indiaDay(now).slice(0, 4) ? text : `${text} ${y}`;
}

/** "6200.00" → "₹6,200"; paise only when there are some. String in, string out: money is never a float. */
export function parentMoney(amount: string): string {
  const [whole = "0", paise = ""] = amount.replace(/^-/, "").split(".");
  const digits = whole.replace(/^0+(?=\d)/, "");
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ",");
  const grouped = head ? `${head},${digits.slice(-3)}` : digits;
  const cents = paise.padEnd(2, "0").slice(0, 2);
  return `₹${grouped}${cents === "00" ? "" : `.${cents}`}`;
}

const someMoney = (amount: string | null | undefined) => (amount && /[1-9]/.test(amount) && !amount.startsWith("-") ? parentMoney(amount) : null);
/** "82.50" → "82.5" */
const plain = (n: string) => (n.includes(".") ? n.replace(/\.?0+$/, "") : n);

type Who = { parent?: string | null; child: string; school: string };

/**
 * Every message, ready to send, for one branch. Callers hand over plain data
 * (ISO dates, decimal strings) and get the text in the branch's language.
 */
export function parentMessages(settings: ParentMessageSettings, now: Date = new Date()) {
  const { language } = settings;
  const day = (iso: string) => parentDate(iso, language, now);
  const make = (kind: ParentMessageKind, values: Record<string, string | null | undefined>) =>
    fillParentTemplate(
      kind,
      parentTemplate(settings, kind),
      Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v?.trim() || null])),
    );
  return {
    /** Ends on a new line: the staff member types what it is about. */
    hello: (p: Who) => `${make("hello", p)}\n`,
    dues: ({ amount, since, ...p }: Who & { amount: string; since?: string | null }) =>
      make("dues", { ...p, amount: parentMoney(amount), since: since ? day(since) : null }),
    receipt: ({ amount, date, balance, ...p }: Who & { amount: string; receipt: string; date: string; balance?: string | null }) =>
      make("receipt", { ...p, amount: parentMoney(amount), date: day(date), balance: someMoney(balance) }),
    absent: ({ date, days, ...p }: Who & { date: string; days?: number | null }) =>
      make("absent", { ...p, date: day(date), days: days && days > 1 ? String(days) : null }),
    /** Counted on marked days only: a day the school forgot to mark is not a day the child missed. */
    lowAttendance: ({ attended, marked, ...p }: Who & DaysMarked) =>
      make("low_attendance", { ...p, came: daysOf(settings.language, attended, marked), percent: `${Math.round((attended / marked) * 100)}%` }),
    homework: (p: Who & { homework: string; subject: string }) => make("homework", p),
    result: ({ total, fullMarks, percent, ...p }: Who & { exam: string; total: string | null; fullMarks: string | null; percent: string | null; grade: string | null }) => {
      const marks = total && fullMarks ? `${plain(total)}/${plain(fullMarks)}` : null;
      const pct = percent ? `${plain(Number(percent).toFixed(1))}%` : null;
      return make("result", { ...p, marks: marks && pct ? `${marks} (${pct})` : (marks ?? pct) });
    },
    admission: ({ admissionNumber, className, ...p }: Who & { admissionNumber: string; className?: string | null }) =>
      make("admission", { ...p, admission_no: admissionNumber, class: className }),
    familyCode: ({ expiresAt, phone: digits, resetsPassword, ...p }: Who & { phone: string; code: string; expiresAt: string; resetsPassword: boolean }) =>
      make(resetsPassword ? "family_code_reset" : "family_code", {
        ...p,
        phone: `${digits.slice(0, 5)} ${digits.slice(5)}`,
        until: day(expiresAt),
      }),
    enquiry: (p: { parent?: string | null; school: string }) => make("enquiry", p),
  };
}
export type ParentMessages = ReturnType<typeof parentMessages>;

/** Example values for the editor's preview. */
export function parentSample(kind: ParentMessageKind, language: ParentLanguage, schoolName: string, now: Date = new Date()): Record<string, string> {
  const bn = language === "bn";
  const day = (offset: number) => parentDate(indiaDay(new Date(now.getTime() + offset * 86_400_000)), language, now);
  return {
    parent: bn ? "রাকেশ দাস" : "Rakesh Das",
    child: bn ? "অনন্যা দাস" : "Ananya Das",
    school: schoolName,
    amount: "₹6,200",
    since: day(-40),
    receipt: "R-0142",
    date: day(0),
    balance: "₹1,500",
    days: "3",
    came: daysOf(language, 58, 85),
    percent: "68%",
    homework: bn ? "ভগ্নাংশ, পাতা 42" : "Fractions, page 42",
    subject: bn ? "অঙ্ক" : "Maths",
    exam: bn ? "হাফ ইয়ারলি" : "Half Yearly",
    marks: "412/500 (82.4%)",
    grade: "A",
    admission_no: "2026-118",
    class: bn ? "ক্লাস 6 A" : "Class 6 A",
    phone: "98123 00001",
    code: "482913",
    until: day(30),
  };
}
