import { Redirect } from "expo-router";

import { FamilyExamsPreview } from "../family/screens/exams/preview";

/** Dev-only: `mskool://family-exams-preview?case=results` shows family Exams on sample data. Release builds redirect home. */
export default function FamilyExamsPreviewRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <FamilyExamsPreview />;
}
