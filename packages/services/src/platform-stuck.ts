import type { PlatformSetup, SetupStep } from "@repo/contracts";

import { SETUP_STEPS } from "./setup-steps";

export const SETUP_TITLES: ReadonlyMap<string, string> = new Map(SETUP_STEPS.map((s) => [s.key, s.title]));

/** Worth doing, but nothing stops for want of them: named only when nothing else is left. */
const CAN_WAIT = new Set(["school.details", "staffAttendance.start", "payroll.start"]);

/**
 * Where a school is stuck. Not the setup page's "next", which is the first open
 * step in the list: a school that never typed its address but is billing isn't
 * stuck on its address. It is the open step that the most waiting steps need,
 * directly or through each other; then the order of the list.
 */
export function stuckOn(steps: readonly Pick<SetupStep, "key" | "state" | "fact" | "optional" | "later">[]): PlatformSetup["stuckOn"] {
  const waiting = new Set(steps.filter((s) => s.state === "wait").map((s) => s.key));
  const heldBy = (key: string) => {
    const held = new Set<string>();
    const visit = (need: string) => {
      for (const d of SETUP_STEPS) {
        if (waiting.has(d.key) && !held.has(d.key) && d.needs?.includes(need)) {
          held.add(d.key);
          visit(d.key);
        }
      }
    };
    visit(key);
    return held.size;
  };
  const canWait = (s: (typeof steps)[number]) => Number(s.optional || CAN_WAIT.has(s.key));
  const [worst] = steps
    .filter((s) => (s.state === "next" || s.state === "todo") && !s.later)
    .map((s) => ({ ...s, holdsUp: heldBy(s.key) }))
    .sort((a, b) => b.holdsUp - a.holdsUp || canWait(a) - canWait(b));
  return worst ? { key: worst.key, title: SETUP_TITLES.get(worst.key) ?? worst.key, fact: worst.fact, holdsUp: worst.holdsUp } : null;
}
