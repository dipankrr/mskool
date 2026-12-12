import type { SetupStepRow } from "../hub/use-setup-status";

/** The next thing to do: the same group's next open step, else wherever setup is up to. */
export function nextAfter(steps: readonly SetupStepRow[], key: string): SetupStepRow | null {
  const open = steps.filter((s) => s.key !== key && !s.later && (s.state === "next" || s.state === "todo"));
  const group = steps.find((s) => s.key === key)?.module;
  return open.find((s) => s.module === group) ?? open.find((s) => s.state === "next") ?? open[0] ?? null;
}
