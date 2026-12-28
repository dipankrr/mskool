import type { NoticeAudience, NoticeOptions, NoticeReach, NoticeRow, NoticeState, NoticeTag } from "@repo/contracts";

import type { AppIconName } from "../components/app-icon";
import { dueInstant } from "./homework";
import { formatClock, formatReadableDate, formatShortWeekday, localDateToIso } from "./format";
import { noticesCopy as words } from "./notices-copy";

/** Notices (ADR-119): the screens' rules, pure. The limits are the contract's; `@repo/contracts` itself can't run on the phone. */

export const TITLE_MAX = 120;
export const BODY_MAX = 4000;
export const REPLY_MAX = 1000;
export const RETURN_NOTE_MAX = 500;
export const FILES_MAX = 5;
export const FILE_MAX_BYTES = 8 * 1024 * 1024;

export const TAG_ICON: Record<NoticeTag, AppIconName> = {
  general: "notice",
  academics: "subject",
  exams: "exams",
  fees: "fees",
  events: "event",
  holidays: "shiftDay",
  meetings: "students",
  sports: "sport",
  transport: "bus",
};
export const TAGS = Object.keys(TAG_ICON) as NoticeTag[];

export type NoticeView = "all" | "mine" | "to_approve" | "scheduled" | "need_answer";

/** The lists a person gets. Someone who only reads has one, so no choice at all. */
export function viewsFor(may: { write: boolean; approve: boolean }): NoticeView[] {
  if (!may.write && !may.approve) return ["all"];
  return ["all", "mine", ...(may.approve ? (["to_approve"] as const) : []), "scheduled", "need_answer"];
}

// ── Who gets it ─────────────────────────────────────────────────────────────

export type Picked = { wholeSchool: boolean; staff: boolean; classIds: string[]; sectionIds: string[] };
export const NOBODY: Picked = { wholeSchool: false, staff: false, classIds: [], sectionIds: [] };

type PickClass = NoticeOptions["classes"][number];

const without = (ids: readonly string[], drop: readonly string[]) => ids.filter((id) => !drop.includes(id));

/** A teacher with one section has nothing to choose, so it is chosen. */
export function startingPick(options: NoticeOptions): Picked {
  if (options.mayWholeSchool || options.mayStaff) return NOBODY;
  const sections = options.classes.flatMap((c) => c.sections);
  return options.classes.length === 1 && sections.length === 1 ? { ...NOBODY, sectionIds: [sections[0]!.id] } : NOBODY;
}

/** An edited notice's own choice, without what this person can't pick (a class since closed). */
export function pickFrom(
  notice: { audience: { toFamilies: boolean; toStaff: boolean; wholeSchool: boolean }; picked: { classIds: string[]; sectionIds: string[] } },
  options: NoticeOptions,
): Picked {
  const wholes = options.classes.filter((c) => c.whole).map((c) => c.id);
  const sections = options.classes.flatMap((c) => c.sections.map((s) => s.id));
  return {
    wholeSchool: options.mayWholeSchool && notice.audience.toFamilies && notice.audience.wholeSchool,
    staff: options.mayStaff && notice.audience.toStaff,
    classIds: notice.picked.classIds.filter((id) => wholes.includes(id)),
    sectionIds: notice.picked.sectionIds.filter((id) => sections.includes(id)),
  };
}

export const toggleWholeSchool = (p: Picked): Picked => ({ ...p, wholeSchool: !p.wholeSchool, classIds: [], sectionIds: [] });

export const classOn = (p: Picked, c: PickClass) =>
  p.classIds.includes(c.id) || (!c.whole && c.sections.length > 0 && c.sections.every((s) => p.sectionIds.includes(s.id)));

export const sectionOn = (p: Picked, c: PickClass, sectionId: string) => p.classIds.includes(c.id) || p.sectionIds.includes(sectionId);

/** The class as a whole; for someone who may only pick sections, all of theirs. */
export function toggleClass(p: Picked, c: PickClass): Picked {
  const ids = c.sections.map((s) => s.id);
  const on = classOn(p, c);
  const rest = { ...p, wholeSchool: false, classIds: without(p.classIds, [c.id]), sectionIds: without(p.sectionIds, ids) };
  if (on) return rest;
  return c.whole ? { ...rest, classIds: [...rest.classIds, c.id] } : { ...rest, sectionIds: [...rest.sectionIds, ...ids] };
}

/** Taking one section out of a whole class leaves the others picked. */
export function toggleSection(p: Picked, c: PickClass, sectionId: string): Picked {
  if (p.classIds.includes(c.id)) {
    const others = without(c.sections.map((s) => s.id), [sectionId]);
    return { ...p, classIds: without(p.classIds, [c.id]), sectionIds: [...p.sectionIds, ...others] };
  }
  const on = p.sectionIds.includes(sectionId);
  return { ...p, wholeSchool: false, sectionIds: on ? without(p.sectionIds, [sectionId]) : [...p.sectionIds, sectionId] };
}

/** Null while nobody is picked. */
export function audienceOf(p: Picked): NoticeAudience | null {
  const toFamilies = p.wholeSchool || p.classIds.length + p.sectionIds.length > 0;
  if (!toFamilies && !p.staff) return null;
  return { toFamilies, toStaff: p.staff, wholeSchool: p.wholeSchool, classIds: p.classIds, sectionIds: p.sectionIds };
}

export function pickedLabels(p: Picked, options: NoticeOptions): string[] {
  return options.classes.flatMap((c) =>
    p.classIds.includes(c.id) ? [c.name] : c.sections.filter((s) => p.sectionIds.includes(s.id)).map((s) => `${c.name} ${s.name}`),
  );
}

/** "Class 7 A, Class 8 and 3 more, all staff". Null when nobody is picked. */
export function audienceLine(
  a: { toFamilies: boolean; toStaff: boolean; wholeSchool: boolean; labels: readonly string[] },
  show = 2,
): string | null {
  const shown = a.labels.slice(0, show).join(", ");
  const classes = a.labels.length > show ? words.andMore(shown, a.labels.length - show) : shown;
  const families = !a.toFamilies ? "" : a.wholeSchool ? words.wholeSchool : classes;
  if (!families) return a.toStaff ? words.allStaff : null;
  return a.toStaff ? words.andStaff(families) : families;
}

/** How far it goes: one line per kind of reader, then who misses out. */
export function reachLines(reach: NoticeReach, a: { toFamilies: boolean; toStaff: boolean }): { lines: string[]; missing: string | null } {
  const lines: string[] = [];
  if (a.toFamilies) lines.push(reach.students === 0 ? words.reach.noStudents : words.reach.students(reach.students, reach.studentsWithApp));
  if (a.toStaff) lines.push(reach.staff === 0 ? words.reach.noStaff : words.reach.staff(reach.staff));
  const left = a.toFamilies ? reach.students - reach.studentsWithApp : 0;
  return { lines, missing: left > 0 ? words.reach.missing(left) : null };
}

// ── When ────────────────────────────────────────────────────────────────────

export type When = { later: boolean; day: string; time: string };

export function startingWhen(publishAt: string | null, now: Date): When {
  const at = publishAt ? new Date(publishAt) : null;
  if (at && at > now) return { later: true, day: localDateToIso(at), time: clockOf(at) };
  return { later: false, day: localDateToIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)), time: "08:00" };
}

const clockOf = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** Null sends it now. */
export const publishAtOf = (when: When): string | null => (when.later ? dueInstant(when.day, when.time) : null);

/**
 * Phone alerts wait from 22:00 to 07:00 India time (`notify/time.ts`), wherever
 * this phone's own clock is set.
 */
export function alertWaitsForMorning(at: Date): boolean {
  const hour = new Date(at.getTime() + 5.5 * 3600_000).getUTCHours();
  return hour >= 22 || hour < 7;
}

/** The same time inside a sentence: "goes tomorrow, 8:00 am". */
export const midSentence = (time: string) => time.replace(/^(Today|Yesterday|Tomorrow)/, (w) => w.toLowerCase());

/** "Today, 10:30 am", "Yesterday, 4:00 pm", "Mon 22 Dec, 8:00 am"; another year is written out. */
export function noticeTime(iso: string, now: Date): string {
  const at = new Date(iso);
  const day = localDateToIso(at);
  const near = (step: number) => localDateToIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + step));
  const clock = formatClock(clockOf(at));
  const label =
    day === near(0)
      ? words.today
      : day === near(-1)
        ? words.yesterday
        : day === near(1)
          ? words.tomorrow
          : at.getFullYear() === now.getFullYear()
            ? formatShortWeekday(day)
            : formatReadableDate(day);
  return `${label}, ${clock}`;
}

// ── What the button does ────────────────────────────────────────────────────

export type SendKind = "now" | "schedule" | "approval" | "save";

/** What pressing the button will do, as the server decides it (`noticeService.create` and `update`). */
export function sendKind(input: {
  editing: { state: NoticeState; mine: boolean } | null;
  needsApproval: boolean;
  later: boolean;
}): SendKind {
  const { editing, needsApproval, later } = input;
  if (editing?.state === "sent") return "save";
  // An approver tidying someone's waiting notice leaves it waiting.
  if (editing?.state === "waiting" && (needsApproval || !editing.mine)) return "save";
  if (needsApproval) return "approval";
  if (editing?.state === "scheduled" && later) return "save";
  return later ? "schedule" : "now";
}

/** A list row's small line: who it is for, who wrote it, when. */
export function rowLine(row: Pick<NoticeRow, "audience" | "mine" | "authorName" | "publishAt" | "createdAt" | "state">, now: Date): string {
  // The time wraps as one piece, never with "pm" alone on a line.
  const time = noticeTime(row.publishAt ?? row.createdAt, now).replace(/ /g, "\u00a0");
  return [audienceLine(row.audience, 1), row.mine ? null : row.authorName, row.state === "scheduled" ? words.goesOut(midSentence(time)) : time]
    .filter(Boolean)
    .join(" · ");
}

/** The notice as a WhatsApp message to a class group: bold title, the words, the school. */
export function groupMessage(notice: { title: string; body: string }, school: string): string {
  return [`*${notice.title.trim()}*`, notice.body.trim(), school].filter(Boolean).join("\n\n");
}

/** What may be attached from this pick, and what to say about the rest. */
export function acceptFiles<T extends { sizeBytes?: number | null }>(picked: readonly T[], have: number): { take: T[]; message: string | null } {
  const fits = picked.filter((f) => (f.sizeBytes ?? 0) <= FILE_MAX_BYTES);
  const take = fits.slice(0, Math.max(0, FILES_MAX - have));
  const message = fits.length < picked.length ? words.files.tooBig : take.length < fits.length ? words.files.full : null;
  return { take, message };
}
