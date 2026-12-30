import { scopeWhere, type DataScope } from "@repo/authz";
import { assignmentTargets, assignments, sections } from "@repo/db/schema";
import { eq, or, sql, type SQL } from "drizzle-orm";

/**
 * WHO SEES AND DOES WHAT WITH HOMEWORK (ADR-129).
 *
 * One person often wears two hats: a class teacher of 6A who teaches Maths in
 * 7B, a principal who teaches one section. So their reach is kept in two parts
 * and never blurred into "everything in the school":
 *
 *   wide   where a role other than subject teacher reaches, at its true level:
 *          a branch for a principal, one class or section for a class teacher.
 *          Every subject there.
 *   pairs  the (section, subject) pairs they teach themselves.
 *
 * Homework is theirs to open when they gave it, when it went to a section in
 * `wide`, or when it matches one of their `pairs`.
 */

/** A teacher's (section, subject) pair. */
export type TeachingPair = { sectionId: string; subjectId: string };

/** `mine`: what I teach and gave. `all`: everything I may see. */
export type HomeworkView = "mine" | "all";

export type HomeworkAccess = {
  userId: string;
  /** The branch being worked in. Every read is held to it. */
  school: DataScope;
  wide: DataScope[];
  pairs: TeachingPair[];
  /** Omitted = `all`. */
  view?: HomeworkView;
};

/** A section as the reach question sees it. */
export type SectionPlace = { sectionId: string; classId: string };

const SECTION_COLS = {
  organizationId: sections.organizationId,
  schoolId: sections.schoolId,
  classId: sections.classId,
  sectionId: sections.id,
} as const;

/** The wide grants that count for the view being shown. */
export function wideOf(access: HomeworkAccess): DataScope[] {
  return access.view === "mine" ? [] : access.wide;
}

/** True when a role other than subject teacher reaches this section. */
export function inWide(scopes: DataScope[], at: SectionPlace): boolean {
  return scopes.some((s) =>
    s.sectionId ? s.sectionId === at.sectionId : s.classId ? s.classId === at.classId : true,
  );
}

/** May they act on this subject in this section? */
export function reaches(access: HomeworkAccess, at: SectionPlace, subjectId: string): boolean {
  return (
    inWide(wideOf(access), at) ||
    access.pairs.some((p) => p.sectionId === at.sectionId && p.subjectId === subjectId)
  );
}

/** How far a person's other roles reach, for the switch on Home. */
export function wideLevel(access: HomeworkAccess): "none" | "class" | "school" {
  if (access.wide.length === 0) return "none";
  return access.wide.some((s) => !s.classId && !s.sectionId) ? "school" : "class";
}

/** The rows of `assignments` this person may see. Never empty. */
export function visibleTo(access: HomeworkAccess): SQL {
  const parts: SQL[] = [eq(assignments.createdBy, access.userId)];
  const wide = wideOf(access);
  if (wide.some((s) => !s.classId && !s.sectionId)) return sql`true`;
  if (wide.length) {
    parts.push(
      sql`exists (select 1 from ${assignmentTargets} inner join ${sections} on ${sections.id} = ${assignmentTargets.sectionId} where ${assignmentTargets.assignmentId} = ${assignments.id} and ${scopeWhere(wide, SECTION_COLS)})`,
    );
  }
  if (access.pairs.length) {
    const list = sql.join(
      access.pairs.map((p) => sql`(${p.sectionId}::uuid, ${p.subjectId}::uuid)`),
      sql`, `,
    );
    parts.push(
      sql`exists (select 1 from ${assignmentTargets} where ${assignmentTargets.assignmentId} = ${assignments.id} and (${assignmentTargets.sectionId}, ${assignments.subjectId}) in (${list}))`,
    );
  }
  return or(...parts)!;
}
