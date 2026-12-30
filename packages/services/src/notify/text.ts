/**
 * NOTIFICATION TEXT as templates. Every kind ships English text with named
 * fill-ins ("{child} was marked absent today"); a school may replace any of
 * it with its own words, in any language, from Settings → Notifications.
 *
 * Rules that keep a school's text safe:
 * - Only the fill-ins a kind lists can be used; a save with any other `{…}`
 *   is refused, so a template can never print a blank or a raw name.
 * - No kind offers marks or money as a fill-in: lock screens are public.
 * - Fill-ins are put in once, left to right; a value that itself holds
 *   "{child}" (a homework title, say) is printed as typed, never filled.
 *
 * A school's "Bangla dates" switch only changes how its OWN text shows dates,
 * counts and lists. The built-in English text always stays all English.
 */

import type { NightHours } from "./time";

export type TextLang = "en" | "bn";

export type RenderInput = {
  /** The child's first name (family kinds). */
  name: string;
  /** How many items the row now holds (1 when not grouped). */
  count: number;
  /** Every item's label, oldest first. */
  labels: string[];
  /** The labels of those marked not done (homework results only). */
  notDone?: string[];
  params: Record<string, unknown>;
};

/** How dates, counts and "a, b and 3 more" are written. */
export type Fmt = {
  day: (iso: string) => string;
  num: (n: number) => string;
  list: (labels: string[]) => string;
  /** "3 hours", "30 minutes": how long is left. */
  left: (minutes: number) => string;
};

export type TextCase = {
  /** When this text is used, for the editor ("One homework", "Several"). */
  when: string;
  title: string;
  body: string;
};

export type KindText = {
  /** The kind's name in the editor ("Marked absent"). */
  name: string;
  /** Who gets it and when, in one line. */
  about: string;
  /** The fill-ins this kind offers: name → what it holds, shown as chips. */
  fills: Record<string, string>;
  /** Default text per case. The first case is the usual one. */
  cases: Record<string, TextCase>;
  /** Which case a row uses. Default: "many" when it holds several items and the kind has one, else the first case. */
  pick?: (input: RenderInput) => string;
  /** The fill-in values for one row. Every name in `fills` must get a value. */
  values: (input: RenderInput, f: Fmt) => Record<string, string>;
  /** Sample values for the editor's preview, before formatting. */
  sample: RenderInput;
};

/** A school's own text, its date style and the kinds it has turned off. */
export type SchoolText = {
  lang: TextLang;
  /** `${kind}:${case}` → the school's title and body. */
  custom: Map<string, { title: string; body: string }>;
  off: Set<string>;
  /** When this school's phones stay quiet. */
  night: NightHours;
};

export const TITLE_MAX = 120;
export const BODY_MAX = 300;

const MONTH_DAY_EN: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" };
const MONTH_DAY_BN: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" };

function dayIn(lang: TextLang) {
  return (iso: string): string => {
    const day = new Date(`${iso}T00:00:00Z`);
    // A missing or bad date must never print "Invalid Date" on a parent's phone.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(day.getTime())) return lang === "bn" ? "সেদিন" : "that day";
    return lang === "bn"
      ? new Intl.DateTimeFormat("bn-IN", MONTH_DAY_BN).format(day)
      : day.toLocaleDateString("en-IN", MONTH_DAY_EN);
  };
}

const bnNum = new Intl.NumberFormat("bn-IN", { useGrouping: false });

export const FMT: Record<TextLang, Fmt> = {
  en: {
    day: dayIn("en"),
    num: (n) => String(n),
    list: (labels) => (labels.length <= 3 ? labels.join(", ") : `${labels.slice(0, 3).join(", ")} and ${labels.length - 3} more`),
    left: (m) => {
      const h = Math.round(m / 60);
      return m >= 90 ? `${h} hours` : m >= 55 ? "1 hour" : `${Math.max(1, Math.round(m))} minutes`;
    },
  },
  bn: {
    day: dayIn("bn"),
    num: (n) => bnNum.format(n),
    list: (labels) =>
      labels.length <= 3 ? labels.join(", ") : `${labels.slice(0, 3).join(", ")} ও আরও ${bnNum.format(labels.length - 3)}টি`,
    left: (m) => {
      const h = Math.round(m / 60);
      return m >= 90 ? `${bnNum.format(h)} ঘণ্টা` : m >= 55 ? "১ ঘণ্টা" : `${bnNum.format(Math.max(1, Math.round(m)))} মিনিট`;
    },
  },
};

const FILL = /\{([a-z_]+)\}/g;

/** Puts the values in, once, left to right. An unknown name prints nothing. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(FILL, (_m, name: string) => values[name] ?? "");
}

/**
 * What is wrong with a school's template, in words for the editor; empty when
 * it is fine. Checks the fill-ins only, not the length.
 */
export function templateProblems(template: string, allowed: readonly string[]): string[] {
  const out: string[] = [];
  const unknown = new Set<string>();
  for (const m of template.matchAll(FILL)) if (!allowed.includes(m[1]!)) unknown.add(m[1]!);
  if (unknown.size) out.push(`${[...unknown].map((n) => `{${n}}`).join(", ")} can't be used here.`);
  // A brace left over once the real fill-ins are taken out is a typo: "{child" or "{Child}".
  if (/[{}]/.test(template.replace(FILL, ""))) out.push("Check the { } — a fill-in is written like {child}.");
  return out;
}

export function caseOf(text: KindText, input: RenderInput): string {
  const keys = Object.keys(text.cases);
  if (text.pick) {
    const k = text.pick(input);
    if (k in text.cases) return k;
  }
  if (input.count > 1 && "many" in text.cases) return "many";
  return keys[0]!;
}

/** The title and body for one row: the school's own text if it has some, else the built-in English. */
export function renderText(kind: string, text: KindText, input: RenderInput, school?: SchoolText | null): { title: string; body: string } {
  const key = caseOf(text, input);
  const own = school?.custom.get(`${kind}:${key}`);
  if (own) {
    try {
      const v = text.values(input, FMT[school!.lang]);
      const title = fillTemplate(own.title, v).trim();
      const body = fillTemplate(own.body, v).trim();
      if (title) return { title: title.slice(0, 190), body: body.slice(0, 490) };
    } catch (e) {
      console.error(`[notify] school text for ${kind}:${key} failed; using the default`, e);
    }
  }
  const v = text.values(input, FMT.en);
  const def = text.cases[key]!;
  return { title: fillTemplate(def.title, v).trim().slice(0, 190), body: fillTemplate(def.body, v).trim().slice(0, 490) };
}
