import type { DataScope } from "@repo/authz";
import {
  EMPTY_SETUP,
  type TimetableLesson,
  type TimetableSetup,
} from "@repo/contracts/timetable";
import { db } from "@repo/db";
import { academicYears, sections, timetableLessons as L, timetables as T } from "@repo/db/schema";
import { and, asc, desc, eq, gt, inArray, lte, or, sql, type SQL } from "drizzle-orm";

import { refuse } from "./service-error";

/**
 * The timetable's rows (ADR-104), shared by the timetable service and by what
 * Teaching does to the timetable. Every read and write here names its branch.
 *
 * LOCKING: the draft row is the branch session's one lock. Anything that
 * changes a version, or changes Teaching because of one, takes it first and
 * the assignments after, so a publish and an ending can't cross.
 */

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Executor = typeof db | Tx;
export type Branch = { organizationId: string; schoolId: string };
export type TimetableRow = typeof T.$inferSelect;
type LessonRow = typeof L.$inferSelect;

/** Thirteen values a lesson; Postgres takes 65,535 in one statement. */
const CHUNK = 1000;

export function chunks<X>(rows: readonly X[]): X[][] {
  return Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, i) => rows.slice(i * CHUNK, (i + 1) * CHUNK));
}

/** The whole branch: a class or section scope may not act on its timetable. */
export function branchOf(scope: DataScope): Branch {
  if (!scope.schoolId || scope.classId || scope.sectionId) {
    throw refuse("BAD_REQUEST", "The timetable belongs to the whole branch. Choose the branch first.");
  }
  return { organizationId: scope.organizationId, schoolId: scope.schoolId };
}

const inBranch = (b: Branch) => [eq(T.organizationId, b.organizationId), eq(T.schoolId, b.schoolId)];

export async function sessionOf(ex: Executor, b: Branch, academicYearId: string) {
  const [year] = await ex
    .select({ id: academicYears.id, startDate: academicYears.startDate, endDate: academicYears.endDate })
    .from(academicYears)
    .where(
      and(
        eq(academicYears.id, academicYearId),
        eq(academicYears.organizationId, b.organizationId),
        eq(academicYears.schoolId, b.schoolId),
      ),
    );
  if (!year) throw refuse("NOT_FOUND", "That session isn't in this branch.");
  return year;
}

export async function activeSectionIds(ex: Executor, b: Branch, academicYearId: string): Promise<string[]> {
  const rows = await ex
    .select({ id: sections.id })
    .from(sections)
    .where(
      and(
        eq(sections.organizationId, b.organizationId),
        eq(sections.schoolId, b.schoolId),
        eq(sections.academicYearId, academicYearId),
        eq(sections.status, "active"),
      ),
    );
  return rows.map((r) => r.id);
}

// ── Versions ───────────────────────────────────────────────────────────────

export async function draftOf(ex: Executor, b: Branch, academicYearId: string): Promise<TimetableRow | null> {
  const [row] = await ex
    .select()
    .from(T)
    .where(and(...inBranch(b), eq(T.academicYearId, academicYearId), eq(T.status, "draft")));
  return row ?? null;
}

export async function lockDraft(tx: Tx, b: Branch, academicYearId: string): Promise<TimetableRow | null> {
  const [row] = await tx
    .select()
    .from(T)
    .where(and(...inBranch(b), eq(T.academicYearId, academicYearId), eq(T.status, "draft")))
    .for("update");
  return row ?? null;
}

/** The draft, made if the branch has none yet, and locked. */
export async function openDraft(tx: Tx, b: Branch, academicYearId: string): Promise<TimetableRow> {
  const found = await lockDraft(tx, b, academicYearId);
  if (found) return found;
  await tx.insert(T).values({ ...b, academicYearId, status: "draft", setup: EMPTY_SETUP }).onConflictDoNothing();
  return (await lockDraft(tx, b, academicYearId))!;
}

/** The version running on a date: the latest that has started; published later wins a tie. */
export async function runningOn(ex: Executor, b: Branch, academicYearId: string, date: string): Promise<TimetableRow | null> {
  const [row] = await ex
    .select()
    .from(T)
    .where(and(...inBranch(b), eq(T.academicYearId, academicYearId), eq(T.status, "published"), lte(T.effectiveFrom, date)))
    .orderBy(desc(T.effectiveFrom), desc(T.publishedAt))
    .limit(1);
  return row ?? null;
}

export async function upcomingAfter(ex: Executor, b: Branch, academicYearId: string, date: string): Promise<TimetableRow[]> {
  return ex
    .select()
    .from(T)
    .where(and(...inBranch(b), eq(T.academicYearId, academicYearId), eq(T.status, "published"), gt(T.effectiveFrom, date)))
    .orderBy(asc(T.effectiveFrom), asc(T.publishedAt));
}

export const isDirty = (draft: Pick<TimetableRow, "revision" | "publishedRevision">) => draft.revision !== draft.publishedRevision;

// ── Lessons ────────────────────────────────────────────────────────────────

export const toLesson = (r: LessonRow): TimetableLesson => ({
  ownerId: (r.sectionId ?? r.groupId)!,
  weekday: r.weekday,
  period: r.period,
  subjectId: r.subjectId,
  label: r.label,
  staffId: r.staffId,
  staff2Id: r.staff2Id,
  jointId: r.jointId,
});

export async function lessonRows(ex: Executor, b: Branch, timetableIds: string[], ...where: (SQL | undefined)[]): Promise<LessonRow[]> {
  if (timetableIds.length === 0) return [];
  return ex
    .select()
    .from(L)
    .where(and(eq(L.organizationId, b.organizationId), eq(L.schoolId, b.schoolId), inArray(L.timetableId, timetableIds), ...where));
}

export async function lessonsOf(ex: Executor, b: Branch, timetable: TimetableRow | null, ...where: (SQL | undefined)[]): Promise<TimetableLesson[]> {
  return timetable ? (await lessonRows(ex, b, [timetable.id], ...where)).map(toLesson) : [];
}

/** Lessons in any of these grids, sections' or groups'. */
export const ownedBy = (ownerIds: string[]) => or(inArray(L.sectionId, ownerIds), inArray(L.groupId, ownerIds));

export async function insertLessons(tx: Tx, b: Branch, timetableId: string, setup: TimetableSetup, lessons: readonly TimetableLesson[]) {
  const groups = new Set(setup.groups.map((g) => g.id));
  for (const part of chunks(lessons)) {
    await tx.insert(L).values(
      part.map(({ ownerId, ...lesson }) => ({
        ...b,
        ...lesson,
        timetableId,
        sectionId: groups.has(ownerId) ? null : ownerId,
        groupId: groups.has(ownerId) ? ownerId : null,
      })),
    );
  }
}

export async function deleteCells(tx: Tx, b: Branch, timetableId: string, cells: readonly Pick<TimetableLesson, "ownerId" | "weekday" | "period">[]) {
  for (const part of chunks(cells)) {
    const list = sql.join(
      part.map((c) => sql`(${c.ownerId}::uuid, ${c.weekday}::int, ${c.period}::int)`),
      sql`, `,
    );
    await tx
      .delete(L)
      .where(
        and(
          eq(L.organizationId, b.organizationId),
          eq(L.schoolId, b.schoolId),
          eq(L.timetableId, timetableId),
          sql`(coalesce(${L.sectionId}, ${L.groupId}), ${L.weekday}, ${L.period}) IN (VALUES ${list})`,
        ),
      );
  }
}
