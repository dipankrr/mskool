import { Redirect } from "expo-router";

import { FamilyAttendancePreview } from "../family/screens/attendance/preview";

/** Dev-only: `mskool://family-attendance-preview` shows family Attendance on sample data. Release builds redirect home. */
export default function FamilyAttendancePreviewRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <FamilyAttendancePreview />;
}
