import type { NoticeAudience, NoticeOptions, NoticeState, NoticeTag } from "@repo/contracts";

/**
 * The write page's rules without React: which classes are picked, when it goes
 * out, and what the main button does. Every time here is India time, whatever
 * zone the computer is set to.
 */

/** Typed against the server's own limits, so a change there stops the build here. */
type Limits = typeof import("@repo/contracts");
export const TITLE_MAX: Limits["NOTICE_TITLE_MAX"] = 120;
export const BODY_MAX: Limits["NOTICE_BODY_MAX"] = 4000;
export const REPLY_MAX: Limits["NOTICE_REPLY_MAX"] = 1000;
export const FILES_MAX: Limits["NOTICE_FILES_MAX"] = 5;
export const FILE_BYTES_MAX = 8 * 1024 * 1024;

export const TAGS = ["general", "academics", "exams", "fees", "events", "holidays", "meetings", "sports", "transport"] as const satisfies readonly NoticeTag[];

/* --------------------------------- Classes -------------------------------- */

export type ClassOption = NoticeOptions["classes"][number];
export type Picks = { classIds: readonly string[]; sectionIds: readonly string[] };
export const NO_PICKS: Picks = { classIds: [], sectionIds: [] };

export function sectionPicked(cls: ClassOption, sectionId: string, picks: Picks): boolean {
  return picks.classIds.includes(cls.id) || picks.sectionIds.includes(sectionId);
}

export function classPicked(cls: ClassOption, picks: Picks): "all" | "some" | "none" {
  if (picks.classIds.includes(cls.id)) return "all";
  const n = cls.sections.filter((s) => picks.sectionIds.includes(s.id)).length;
  return n === 0 ? "none" : n === cls.sections.length ? "all" : "some";
}

const without = (cls: ClassOption, picks: Picks): Picks => ({
  classIds: picks.classIds.filter((id) => id !== cls.id),
  sectionIds: picks.sectionIds.filter((id) => !cls.sections.some((s) => s.id === id)),
});

/** Every section picked is the class itself, for someone who may write to the whole class. */
function withSections(cls: ClassOption, sectionIds: readonly string[], picks: Picks): Picks {
  const rest = without(cls, picks);
  if (cls.whole && sectionIds.length === cls.sections.length) return { ...rest, classIds: [...rest.classIds, cls.id] };
  return { ...rest, sectionIds: [...rest.sectionIds, ...sectionIds] };
}

export function toggleClass(cls: ClassOption, picks: Picks): Picks {
  if (classPicked(cls, picks) === "all") return without(cls, picks);
  return withSections(cls, cls.sections.map((s) => s.id), picks);
}

export function toggleSection(cls: ClassOption, sectionId: string, picks: Picks): Picks {
  const now = cls.sections.filter((s) => sectionPicked(cls, s.id, picks)).map((s) => s.id);
  return withSections(cls, now.includes(sectionId) ? now.filter((id) => id !== sectionId) : [...now, sectionId], picks);
}

export function pickAll(classes: readonly ClassOption[]): Picks {
  return classes.reduce<Picks>((p, cls) => withSections(cls, cls.sections.map((s) => s.id), p), NO_PICKS);
}

/** Only what may still be picked: a class can close, or another branch be chosen, while writing. */
export function keepAllowed(classes: readonly ClassOption[], picks: Picks): Picks {
  return {
    classIds: picks.classIds.filter((id) => classes.some((x) => x.id === id && x.whole)),
    sectionIds: picks.sectionIds.filter((id) => classes.some((x) => x.sections.some((s) => s.id === id))),
  };
}

/** The one section someone may write to, or null when there is a choice to make. */
export function onlySection(options: Pick<NoticeOptions, "mayWholeSchool" | "mayStaff" | "classes">): Picks | null {
  if (options.mayWholeSchool || options.mayStaff || options.classes.length !== 1) return null;
  const [cls] = options.classes;
  if (cls!.sections.length === 1) return withSections(cls!, [cls!.sections[0]!.id], NO_PICKS);
  return cls!.sections.length === 0 && cls!.whole ? { classIds: [cls!.id], sectionIds: [] } : null;
}

/** "Class 7", "Class 8 A", in class order: the way the server names them. */
export function pickedLabels(classes: readonly ClassOption[], picks: Picks): string[] {
  return classes.flatMap((cls) =>
    picks.classIds.includes(cls.id) ? [cls.name] : cls.sections.filter((s) => picks.sectionIds.includes(s.id)).map((s) => `${cls.name} ${s.name}`),
  );
}

export type Who = { families: boolean; staff: boolean; whole: boolean; picks: Picks };

/** What to send, or null while nobody is chosen. */
export function audienceOf(who: Who): NoticeAudience | null {
  const some = who.whole || who.picks.classIds.length + who.picks.sectionIds.length > 0;
  if (who.families ? !some : !who.staff) return null;
  const picks = who.families && !who.whole ? who.picks : NO_PICKS;
  return {
    toFamilies: who.families,
    toStaff: who.staff,
    wholeSchool: who.families && who.whole,
    classIds: [...picks.classIds],
    sectionIds: [...picks.sectionIds],
  };
}

/* ----------------------------------- Time ---------------------------------- */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MINUTE = 60_000;

/** "2026-12-30" and "08:00" on an Indian clock, as an instant. Null while half typed. */
export function istInstant(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const at = new Date(`${date}T${time}:00+05:30`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

export function istParts(at: Date): { date: string; time: string } {
  const iso = new Date(at.getTime() + IST_OFFSET_MS).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** Tomorrow at 8 in the morning: a time someone is likely to want. */
export function firstGuess(now: Date): { date: string; time: string } {
  return { date: istParts(new Date(now.getTime() + 24 * 60 * MINUTE)).date, time: "08:00" };
}

export type TimeProblem = "missing" | "past" | "far";
export function timeProblem(publishAt: string | null, now: Date): TimeProblem | null {
  if (!publishAt) return "missing";
  const ahead = new Date(publishAt).getTime() - now.getTime();
  if (ahead <= 0) return "past";
  return ahead > 366 * 24 * 60 * MINUTE ? "far" : null;
}

/** Phones stay silent from 22:00 to 07:00 (packages/services/src/notify/time.ts). */
export function isQuiet(at: Date): boolean {
  const hour = new Date(at.getTime() + IST_OFFSET_MS).getUTCHours();
  return hour >= 22 || hour < 7;
}

/**
 * Whether the phone alert will wait for the morning: "now", "later" for a
 * chosen time, or null. A notice sent now rings a minute after.
 */
export function quietNote(publishAt: string | null, now: Date): "now" | "later" | null {
  if (publishAt) return isQuiet(new Date(publishAt)) ? "later" : null;
  return isQuiet(new Date(now.getTime() + MINUTE)) ? "now" : null;
}

/* ---------------------------------- Saving --------------------------------- */

export type SaveAct = "send" | "schedule" | "approval" | "save";

/** What pressing the main button does, so its words are true. Mirrors `notice.update` on the server. */
export function saveAct(input: { needsApproval: boolean; before: { state: NoticeState; mine: boolean } | null; hasTime: boolean }): SaveAct {
  const { needsApproval, before, hasTime } = input;
  if (before?.state === "sent") return "save";
  // Saving someone else's waiting notice leaves it waiting; so does saving your own.
  if (before?.state === "waiting" && (needsApproval || !before.mine)) return "save";
  if (needsApproval) return "approval";
  if (!hasTime) return "send";
  return before?.state === "scheduled" ? "save" : "schedule";
}

/* --------------------------------- WhatsApp -------------------------------- */

// Longer links are refused on the way to WhatsApp; one Bangla letter takes nine characters.
const LINK_MAX = 6000;

export function shareText(title: string, body: string): string {
  return `*${title.trim()}*\n\n${body.trim()}`;
}

/** wa.me with no number, so the person picks the group. `cut` when the end didn't fit. */
export function shareLink(text: string): { href: string; cut: boolean } {
  const link = (t: string) => `https://wa.me/?text=${encodeURIComponent(t)}`;
  if (link(text).length <= LINK_MAX) return { href: link(text), cut: false };
  const letters = [...text];
  let [fits, over] = [0, letters.length];
  while (over - fits > 1) {
    const mid = (fits + over) >> 1;
    if (link(`${letters.slice(0, mid).join("")}…`).length <= LINK_MAX) fits = mid;
    else over = mid;
  }
  return { href: link(`${letters.slice(0, fits).join("").trimEnd()}…`), cut: true };
}
