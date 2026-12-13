import type { SetupStatus, SetupStepRow } from "../hub/use-setup-status";

/** The next thing to do: the same group's next open step, else wherever setup is up to. */
export function nextAfter(steps: readonly SetupStepRow[], key: string): SetupStepRow | null {
  const open = steps.filter((s) => s.key !== key && !s.later && !s.locked && (s.state === "next" || s.state === "todo"));
  const group = steps.find((s) => s.key === key)?.module;
  return open.find((s) => s.module === group) ?? open.find((s) => s.state === "next") ?? open[0] ?? null;
}

/**
 * A school nobody has started on: it opens on the first questions, however it
 * was reached. One with classes is already working, so the hub only offers them.
 */
export function isUntouched(status: Pick<SetupStatus, "answered" | "hidden" | "session" | "steps">, sessionCount: number): boolean {
  if (status.answered || status.hidden) return false;
  // Sessions but none running: that is settled on the Sessions page.
  if (!status.session && sessionCount > 0) return false;
  return status.steps.find((s) => s.key === "session.classes")?.state !== "done";
}
