import type { AdmissionNumberSettings } from "@repo/contracts";

/** The settings form as typed: numbers stay text until saved. */
export type AdmissionNumberDraft = {
  auto: boolean;
  mode: "follow" | "format";
  prefix: string;
  digits: string;
  start: string;
};

export function draftFromSettings(s: AdmissionNumberSettings): AdmissionNumberDraft {
  return {
    auto: s.auto,
    mode: s.digits === null ? "follow" : "format",
    prefix: s.prefix,
    digits: s.digits === null ? "" : String(s.digits),
    start: s.start === null ? "" : String(s.start),
  };
}

/** Follow mode saves no format; a cleared start means "from 1". */
export function settingsFromDraft(d: AdmissionNumberDraft): AdmissionNumberSettings {
  if (d.mode === "follow") return { auto: d.auto, prefix: "", digits: null, start: null };
  return {
    auto: d.auto,
    prefix: d.prefix.trim(),
    digits: Number(d.digits),
    start: d.start.trim() ? Number(d.start) : null,
  };
}

/** Same rules as the server; only the format fields can be wrong. */
export function validateDraft(
  d: AdmissionNumberDraft,
): Partial<Record<"prefix" | "digits" | "start", string>> {
  const errors: Partial<Record<"prefix" | "digits" | "start", string>> = {};
  if (d.mode !== "format") return errors;
  const prefix = d.prefix.trim();
  if (!/^[A-Za-z0-9/\-_. ]*$/.test(prefix)) errors.prefix = "Use letters, numbers, / - _ . or spaces.";
  else if (/[0-9]$/.test(prefix)) errors.prefix = "End the prefix with a letter or symbol, not a number.";
  const digits = Number(d.digits);
  if (!d.digits || !Number.isInteger(digits) || digits < 1 || digits > 8) {
    errors.digits = "Between 1 and 8.";
  }
  if (d.start.trim()) {
    const start = Number(d.start);
    if (!Number.isInteger(start) || start < 1) errors.start = "A whole number from 1.";
  }
  return errors;
}

/** The first number this format gives, for the "Looks like" line. */
export function sampleNumber(d: AdmissionNumberDraft): string {
  const start = d.start.trim() ? d.start.trim().replace(/^0+(?=\d)/, "") : "1";
  return `${d.prefix.trim()}${start.padStart(Number(d.digits) || 1, "0")}`;
}
