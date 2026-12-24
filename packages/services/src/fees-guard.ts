import { db } from "@repo/db";
import { env } from "./env";
import { feesAlertService, sameProblemKey } from "./fees-alert.service";
import { feesIntegrityService, type FeeRuleBreak } from "./fees-integrity.service";
import { refuse } from "./service-error";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Names the students whose money a save changes. */
export type Touch = (...studentIds: string[]) => void;

/** What the check does with a broken rule (FEES_CHECK_ON_SAVE). An object so tests can turn it. */
export const feesGuard = { mode: env.FEES_CHECK_ON_SAVE };

/** Longer than this and the check gives up; the save goes through. */
const GIVE_UP_MS = 5_000;

type Checked = { breaks: FeeRuleBreak[]; error?: string };

/**
 * EVERY SAVE THAT CHANGES FEES GOES THROUGH HERE.
 *
 * It is one transaction, and just before it commits, the fee rules are checked
 * on the students it touched (docs/design/fee-rules.md, section 12).
 *
 *   watch  the save goes through; a broken rule is recorded and mailed to us
 *   block  a save that breaks a rule is undone and refused; a rule that was
 *          already broken before it never stops it
 *
 * The check can't cost a save: if it fails or is slow, only the check is undone
 * and we are told it didn't run.
 *
 * `outer` runs this inside somebody else's transaction, whose own `moneySave`
 * then does the checking.
 */
export async function moneySave<T>(
  what: string,
  schoolId: string,
  run: (tx: Tx, touch: Touch) => Promise<T>,
  outer?: Tx | typeof db,
): Promise<T> {
  if (outer && outer !== db) return outer.transaction((tx) => run(tx, () => undefined));

  let studentIds: string[] = [];
  let checked: Checked = { breaks: [] };
  try {
    const result = await db.transaction(async (tx) => {
      const touched = new Set<string>();
      const out = await run(tx, (...ids) => ids.forEach((id) => touched.add(id)));
      studentIds = [...touched];
      if (feesGuard.mode === "off" || studentIds.length === 0) return out;
      checked = await checkNow(tx, schoolId, studentIds);
      if (feesGuard.mode === "block" && checked.breaks.length > 0 && (await anyNew(schoolId, studentIds, checked.breaks))) {
        throw refuse(
          "CONFLICT",
          "This was not saved. This student's fees would not add up after it, so nothing was changed. Please contact mskool support.",
        );
      }
      return out;
    });
    return result;
  } finally {
    if (checked.breaks.length > 0 || checked.error) {
      await feesAlertService.report(schoolId, what, checked.breaks, checked.error);
    }
  }
}

/** In a savepoint, so a check that fails takes nothing else with it. */
async function checkNow(tx: Tx, schoolId: string, studentIds: string[]): Promise<Checked> {
  try {
    const breaks = await tx.transaction((inner) =>
      feesIntegrityService.check({ schoolId, studentIds, giveUpMs: GIVE_UP_MS }, inner),
    );
    return { breaks };
  } catch (error) {
    return { breaks: [], error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Whether the save itself broke something. What was wrong before it is read on
 * another connection, which still sees the books as they were. When that can't
 * be told, the answer is no: a payment is never refused on a guess.
 */
async function anyNew(schoolId: string, studentIds: string[], breaks: FeeRuleBreak[]): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const before = await Promise.race([
      feesIntegrityService.check({ schoolId, studentIds }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), GIVE_UP_MS);
      }),
    ]);
    if (!before) return false;
    const old = new Set(before.map(sameProblemKey));
    return breaks.some((b) => !old.has(sameProblemKey(b)));
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
