import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";

import { teachersOf, type TimetableLesson } from "@repo/contracts/timetable";
import type { Board } from "@repo/contracts/timetable-board";

import { formatClock, weekdaySpan } from "../../lib/format";
import { timetableCopy as c } from "./timetable-copy";
import { LABEL_TONE, classTones, subjectTones, type LessonTone } from "./tones";

/** As it arrives: dates are strings on the wire. */
export type Bundle = inferRouterOutputs<AppRouter>["timetable"]["get"];
export type DueChange = inferRouterOutputs<AppRouter>["timetable"]["publishCheck"]["dueChanges"][number];
type Lesson = Pick<TimetableLesson, "subjectId" | "label">;

/** "8 A" from "Class 8" and "A"; a section already called "8A" stays as it is. */
export function shortSection(className: string, name: string): string {
  const cls = className.replace(/^class\s+/i, "").trim();
  if (!name) return cls;
  return name.toLowerCase().startsWith(cls.toLowerCase()) ? name : `${cls} ${name}`;
}
/** A subject with no short name of its own, cut to fit a cell: "Math", "S. Sci". */
export function cutName(name: string): string {
  if (name.length <= 8) return name;
  const [one, two] = name.trim().split(/\s+/) as [string, string?];
  return two ? `${one.charAt(0)}. ${two.slice(0, 3)}` : one.slice(0, 4);
}
const first = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** "Mita Roy: Mon to Sat 6:30 am, was 9:00 am", a few of them, and how many more there are. */
export function dueLines(changes: readonly DueChange[], show = 5): string[] {
  const lines = changes.slice(0, show).map((x) => {
    const same = new Map<string, { days: number[]; before: string; after: string }>();
    for (const d of x.days) {
      const key = `${d.before}|${d.after}`;
      same.set(key, { ...d, days: [...(same.get(key)?.days ?? []), d.weekday] });
    }
    return c.dueChange(x.name, [...same.values()].map((s) => c.dueWas(weekdaySpan(s.days), formatClock(s.after), formatClock(s.before))).join("; "));
  });
  return changes.length > show ? [...lines, c.more(changes.length - show)] : lines;
}

/** Names and colours for everything in one copy of the timetable. */
export function wordsOf(bundle: Bundle) {
  const sections = new Map(bundle.sections.map((s) => [s.id, s]));
  const subjects = new Map(bundle.subjects.map((s) => [s.subjectId, s]));
  const teachers = new Map(bundle.teachers.map((t) => [t.staffId, t]));
  const tones = subjectTones(bundle.subjects.map((s) => s.subjectId));
  const teaches = new Map<string, Set<string>>();
  const assigned = new Map<string, string[]>();
  for (const a of bundle.assignments) {
    teaches.set(a.staffId, (teaches.get(a.staffId) ?? new Set()).add(a.subjectId));
    const k = `${a.sectionId}|${a.subjectId}`;
    assigned.set(k, [...(assigned.get(k) ?? []), a.staffId]);
  }
  const section = (id: string) => {
    const s = sections.get(id);
    return s ? shortSection(s.className, s.name) : "";
  };
  const teacher = (id: string | null) => (id ? (teachers.get(id)?.name ?? "") : "");
  const subjectName = (id: string) => subjects.get(id)?.name ?? "";
  return {
    section,
    /** "7 A", or "7 A + 7 B" for a grid or lesson they share. */
    classes: (sectionIds: readonly string[]) => sectionIds.map(section).join(" + "),
    /** "Class 7 A", but "Nursery A". */
    title: (sectionIds: readonly string[]) => {
      const name = sectionIds.map(section).join(" + ");
      return /^\d/.test(name) ? `Class ${name}` : name;
    },
    classTeacher: (sectionId: string) => teacher(sections.get(sectionId)?.classTeacherId ?? null),
    teacher,
    first: (id: string | null) => first(teacher(id)),
    /** "Anita Sen", or "Anita and Tara" for a lesson with two. */
    staff: (l: Pick<TimetableLesson, "staffId" | "staff2Id">) => {
      const ids = teachersOf(l);
      return ids.length > 1 ? ids.map((id) => first(teacher(id))).join(" and ") : teacher(ids[0] ?? null);
    },
    subjectName,
    what: (l: Lesson) => (l.subjectId ? subjectName(l.subjectId) : (l.label ?? "")),
    short: (l: Lesson) => (l.subjectId ? (subjects.get(l.subjectId)?.shortName || cutName(subjectName(l.subjectId))) : (l.label ?? "")),
    tone: (l: Lesson): LessonTone => (l.subjectId && tones.get(l.subjectId)) || LABEL_TONE,
    /** Each class a teacher has in its own colour, the same on Home and in their week. */
    classTones: (board: Board, staffId: string) => {
      const mine = new Set(board.placed(board.from).filter((l) => teachersOf(l).includes(staffId)).flatMap((l) => l.sectionIds));
      return classTones(bundle.sections.map((s) => s.id).filter((id) => mine.has(id)));
    },
    teachesSubject: (staffId: string, subjectId: string | null) => Boolean(subjectId && teaches.get(staffId)?.has(subjectId)),
    /** What someone teaches: "Maths", "Maths, Science", or nothing yet. */
    subjectsOf: (staffId: string) => [...(teaches.get(staffId) ?? [])].slice(0, 2).map(subjectName).join(", "),
    assigned: (sectionIds: readonly string[], subjectId: string) => [...new Set(sectionIds.flatMap((id) => assigned.get(`${id}|${subjectId}`) ?? []))],
    /** The class's subjects, in its own order. */
    classSubjects: (sectionId: string) => bundle.subjects.filter((s) => s.classId === sections.get(sectionId)?.classId),
    /** Who can be put in front of a class. */
    staffIds: bundle.teachers.filter((t) => t.active && t.teachesClasses).map((t) => t.staffId),
    me: bundle.teachers.find((t) => t.isMe)?.staffId ?? null,
  };
}
export type Words = ReturnType<typeof wordsOf>;
