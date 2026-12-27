import { Redirect } from "expo-router";

import { FamilyHomeworkPreview } from "../family/screens/homework/preview";

/** Dev-only: `mskool://family-homework-preview?case=list` shows family Homework on sample data. Release builds redirect home. */
export default function FamilyHomeworkPreviewRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <FamilyHomeworkPreview />;
}
