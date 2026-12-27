import { router, useLocalSearchParams } from "expo-router";

import { Exams } from "./index";

/** The Exams screen opened on one exam, from Home or a notification. */
export function FamilyExam() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Exams examId={id ?? ""} onBack={() => (router.canGoBack() ? router.back() : router.replace("/family/exams"))} />;
}
