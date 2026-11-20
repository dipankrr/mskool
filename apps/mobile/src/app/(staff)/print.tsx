import { useLocalSearchParams } from "expo-router";

import { PrintScreen } from "../../screens/print";

/**
 * Thin route (ADR-077); the screen lives in `screens/print`. `examId` opens on that
 * exam; `doc=id` opens on ID cards.
 */
export default function Route() {
  const { examId, doc } = useLocalSearchParams<{ examId?: string; doc?: string }>();
  return <PrintScreen examId={examId} doc={doc === "id" ? "id" : "admit"} />;
}
