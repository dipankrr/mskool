import { useLocalSearchParams } from "expo-router";

import { PrintScreen } from "../../screens/print";

/** Thin route (ADR-077); the screen lives in `screens/print`. `examId` opens on that exam. */
export default function Route() {
  const { examId } = useLocalSearchParams<{ examId?: string }>();
  return <PrintScreen examId={examId} />;
}
