import { useActiveContext } from "./use-active-context";

/**
 * Whether the session being viewed still takes fee writes. Once it is closed
 * the fee screens are read-only (collect, billing, concessions and fee-chart
 * edits hide) while payment corrections stay: a cheque can still bounce, and
 * what is owed again goes to the running session (fee rules R22). The server
 * refuses the same writes; this only keeps the buttons honest.
 */
export function useSessionOpen(): boolean {
  const { academicYear } = useActiveContext();
  return academicYear?.status !== "closed";
}
