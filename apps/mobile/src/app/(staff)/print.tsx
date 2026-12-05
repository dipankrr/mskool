import { useLocalSearchParams } from "expo-router";

import { PrintScreen } from "../../screens/print";

/**
 * Thin route (ADR-077); the screen lives in `screens/print`. `examId` opens on that
 * exam; `doc` (`id`, `report`, `slip`) opens on that document.
 */
export default function Route() {
  const { examId, doc } = useLocalSearchParams<{ examId?: string; doc?: string }>();
  const open = doc === "id" || doc === "report" || doc === "slip" ? doc : "admit";
  return <PrintScreen examId={examId} doc={open} />;
}
