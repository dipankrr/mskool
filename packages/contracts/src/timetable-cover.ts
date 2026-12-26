import { slotsOf, dayOf, teachersOf, type PlacedLesson, type TimetableLesson, type TimetableSetup } from "./timetable";
import { oncePerLesson } from "./timetable-board";

/**
 * ONE-DAY COVER (ADR-109). A cover says who takes one period on one date in
 * place of the teacher who is away. The timetable itself never changes: a
 * day's lessons are read, then the covers are laid over them.
 */

/** `awayId` is the teacher in the timetable, `staffId` the one who takes the period. */
export type Cover = { ownerId: string; period: number; awayId: string; staffId: string };
export type AwayPart = "day" | "first" | "second";

/**
 * A weekday's lessons with the covers in place. A cover whose period has since
 * gone to someone else in a newly published timetable no longer fits, and is
 * left out.
 */
export function applyCovers<L extends TimetableLesson>(lessons: readonly L[], covers: readonly Cover[], weekday: number): L[] {
  if (covers.length === 0) return [...lessons];
  const by = new Map(covers.map((c) => [`${c.ownerId}|${c.period}|${c.awayId}`, c.staffId]));
  return lessons.map((l) => {
    if (l.weekday !== weekday) return l;
    const swap = (id: string | null) => (id ? (by.get(`${l.ownerId}|${l.period}|${id}`) ?? id) : id);
    const staffId = swap(l.staffId);
    const staff2Id = swap(l.staff2Id);
    return staffId === l.staffId && staff2Id === l.staff2Id ? l : { ...l, staffId, staff2Id };
  });
}

/** Away for this period? A half-day leave splits the grid's own day by its periods. */
export function awayThen(part: AwayPart | undefined, setup: TimetableSetup, l: Pick<TimetableLesson, "ownerId" | "weekday" | "period">): boolean {
  if (!part || part === "day") return part === "day";
  const middle = Math.ceil(slotsOf(dayOf(setup, l.ownerId, l.weekday)).length / 2);
  return part === "first" ? l.period < middle : l.period >= middle;
}

export type Candidate = {
  staffId: string;
  /** Periods they have that day, covers included. */
  today: number;
  /** Has a lesson before and after, so is surely at school. */
  between: boolean;
  /** Already teaches this class. */
  knowsClass: boolean;
  /** Already teaches this subject somewhere. */
  knowsSubject: boolean;
};
export type CoverNeed = { key: string; lesson: PlacedLesson; free: Candidate[]; suggest: string | null };

/**
 * Who could take each lesson, best first, and one suggestion each that work
 * together: nobody is suggested twice at the same time, and the work spreads.
 *
 * `day` is that day's lessons with the covers already given laid over them.
 */
export function planCovers(args: {
  /** `open`: still needs someone, so gets a suggestion. */
  needs: readonly { lesson: PlacedLesson; open: boolean }[];
  day: readonly PlacedLesson[];
  /** Who may be asked. */
  staffIds: readonly string[];
  /** Is this person away during that lesson? */
  isAway: (staffId: string, lesson: PlacedLesson) => boolean;
  knowsClass: (staffId: string, sectionId: string) => boolean;
  knowsSubject: (staffId: string, subjectId: string) => boolean;
  /** Covers each has taken lately. */
  recent: ReadonlyMap<string, number>;
}): CoverNeed[] {
  const lessons = oncePerLesson(args.day);
  const mine = new Map<string, { a: number; b: number }[]>(args.staffIds.map((id) => [id, []]));
  for (const l of lessons) for (const t of teachersOf(l)) mine.get(t)?.push({ a: l.a, b: l.b });

  const listFor = (l: PlacedLesson): Candidate[] =>
    args.staffIds
      .flatMap((staffId) => {
        const list = mine.get(staffId)!;
        if (teachersOf(l).includes(staffId) || list.some((x) => x.a < l.b && l.a < x.b) || args.isAway(staffId, l)) return [];
        return [
          {
            staffId,
            today: list.length,
            between: list.some((x) => x.b <= l.a) && list.some((x) => x.a >= l.b),
            knowsClass: l.sectionIds.some((id) => args.knowsClass(staffId, id)),
            knowsSubject: l.subjectId !== null && args.knowsSubject(staffId, l.subjectId),
          },
        ];
      })
      .map((c) => ({ c, cost: cost(c, args.recent.get(c.staffId) ?? 0) }))
      .sort((x, y) => x.cost - y.cost)
      .map((x) => x.c);

  const free = new Map(args.needs.map(({ lesson: l }) => [l.key, listFor(l)]));
  // The lesson with the fewest people free chooses first.
  const suggest = new Map<string, string | null>();
  const open = args.needs.filter((n) => n.open).map((n) => n.lesson);
  for (const l of open.sort((x, y) => free.get(x.key)!.length - free.get(y.key)!.length)) {
    const pick = listFor(l)[0]?.staffId ?? null;
    suggest.set(l.key, pick);
    if (pick) mine.get(pick)!.push({ a: l.a, b: l.b });
  }
  return args.needs.map(({ lesson: l }) => ({ key: l.key, lesson: l, free: free.get(l.key)!, suggest: suggest.get(l.key) ?? null }));
}

/** Lower is better: knows the class, is at school anyway, and has the lighter day. */
function cost(c: Candidate, recent: number): number {
  return c.today + recent * 0.5 + (c.today === 0 ? 5 : 0) - (c.between ? 1.5 : 0) - (c.knowsClass ? 3 : 0) - (c.knowsSubject ? 1.5 : 0);
}
