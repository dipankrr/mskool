import type { Executor } from "./timetable-store";
import { toCents } from "./fees-maths";
import { refuse } from "./service-error";
import {
  feeStructureLines,
  studentFeeAssignments,
  type FeeBreakupPart,
  type FeeBreakupVersion,
  type FeePlanMove,
} from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";

/**
 * A FEE'S BREAKUP (ADR-133): "Admission Fee 5,000" printed as registration,
 * library, sports. It is for paper only and lives on the plan's line. Dues,
 * payments, balances and reports never read it; papers look it up here.
 */

export const currentBreakup = (versions: readonly FeeBreakupVersion[]): FeeBreakupPart[] => versions.at(-1)?.parts ?? [];

export const partsTotal = (parts: readonly FeeBreakupPart[]): bigint =>
  parts.reduce((sum, part) => sum + toCents(part.amount), 0n);

const sameParts = (a: readonly FeeBreakupPart[], b: readonly FeeBreakupPart[]) =>
  a.length === b.length && a.every((part, i) => part.name === b[i]!.name && toCents(part.amount) === toCents(b[i]!.amount));

/**
 * The line's versions after a save. Refuses a breakup that doesn't add up to
 * the fee, or one on a fee charged more than once.
 */
export function savedBreakups(
  versions: FeeBreakupVersion[],
  asked: FeeBreakupPart[] | undefined,
  line: { frequency: string; amount: string },
  now: string,
): FeeBreakupVersion[] {
  // Charged every month now: it can't have one, asked or not.
  if (line.frequency !== "once") {
    if (asked && asked.length > 0) throw refuse("BAD_REQUEST", "Only a fee charged once can have a breakup.");
    return currentBreakup(versions).length > 0 ? [...versions, { at: now, parts: [] }] : versions;
  }
  const parts = asked ?? currentBreakup(versions);
  if (parts.length > 0 && partsTotal(parts) !== toCents(line.amount)) {
    throw refuse("BAD_REQUEST", "The breakup doesn't add up to the fee. Change its parts along with the amount.");
  }
  return sameParts(parts, currentBreakup(versions)) ? versions : [...versions, { at: now, parts }];
}

/**
 * The parts to print for a due of this amount: those in force at `at` (when it
 * was first paid; null while unpaid), else the ones added first afterwards, else
 * older ones that fit. Never parts that don't add up to the due.
 */
export function partsFor(versions: readonly FeeBreakupVersion[], amount: bigint, at: Date | null): FeeBreakupPart[] | null {
  const when = at?.toISOString() ?? null;
  const before = when === null ? [...versions] : versions.filter((v) => v.at <= when);
  const after = when === null ? [] : versions.filter((v) => v.at > when);
  const inForce = before.at(-1);
  // The school had taken the breakup off by then.
  if (inForce && inForce.parts.length === 0) return null;
  const fits = (v: FeeBreakupVersion) => v.parts.length > 0 && partsTotal(v.parts) === amount;
  return ([...before].reverse().find(fits) ?? after.find(fits))?.parts ?? null;
}

/** The plan a student was on at a moment; null means now. */
export function planAt(current: string, moves: readonly FeePlanMove[], at: Date | null): string {
  if (!at) return current;
  return moves.find((move) => new Date(move.at) > at)?.fromStructureId ?? current;
}

export type BreakupLookup = {
  parts: (due: { assignmentId: string | null; feeHeadId: string; amount: bigint; at: Date | null }) => FeeBreakupPart[] | null;
  /** The fee is charged only to new students on this student's plan. */
  newOnly: (assignmentId: string | null, feeHeadId: string) => boolean;
};

/** Reads the plans behind some students' fees once, for any number of dues. */
export async function loadBreakups(
  exec: Executor,
  organizationId: string,
  assignmentIds: (string | null)[],
): Promise<BreakupLookup> {
  const ids = [...new Set(assignmentIds.flatMap((id) => id ?? []))];
  const assignments =
    ids.length === 0
      ? []
      : await exec
          .select({
            id: studentFeeAssignments.id,
            planId: studentFeeAssignments.feeStructureId,
            plans: studentFeeAssignments.plans,
            moves: studentFeeAssignments.planMoves,
          })
          .from(studentFeeAssignments)
          .where(and(inArray(studentFeeAssignments.id, ids), eq(studentFeeAssignments.organizationId, organizationId)));
  const plansOf = (a: (typeof assignments)[number]) => [
    ...new Set([a.planId, ...a.plans.map((span) => span.feeStructureId), ...a.moves.map((move) => move.fromStructureId)]),
  ];
  const planIds = [...new Set(assignments.flatMap(plansOf))];
  const lines =
    planIds.length === 0
      ? []
      : await exec
          .select({
            planId: feeStructureLines.feeStructureId,
            feeHeadId: feeStructureLines.feeHeadId,
            whoPays: feeStructureLines.whoPays,
            breakups: feeStructureLines.breakups,
          })
          .from(feeStructureLines)
          .where(
            and(
              inArray(feeStructureLines.feeStructureId, planIds),
              eq(feeStructureLines.organizationId, organizationId),
              eq(feeStructureLines.frequency, "once"),
            ),
          );
  const byId = new Map(assignments.map((a) => [a.id, a]));
  const lineOf = new Map(lines.map((line) => [`${line.planId}|${line.feeHeadId}`, line]));
  return {
    parts: ({ assignmentId, feeHeadId, amount, at }) => {
      const assignment = assignmentId ? byId.get(assignmentId) : undefined;
      if (!assignment) return null;
      const first = planAt(assignment.planId, assignment.moves, at);
      // Moved since: a due left at the old plan's price finds its parts there.
      for (const plan of [first, ...plansOf(assignment).filter((id) => id !== first)]) {
        const parts = partsFor(lineOf.get(`${plan}|${feeHeadId}`)?.breakups ?? [], amount, at);
        if (parts) return parts;
      }
      return null;
    },
    newOnly: (assignmentId, feeHeadId) => {
      const assignment = assignmentId ? byId.get(assignmentId) : undefined;
      if (!assignment) return false;
      return plansOf(assignment).some((plan) => lineOf.get(`${plan}|${feeHeadId}`)?.whoPays === "new_students");
    },
  };
}
