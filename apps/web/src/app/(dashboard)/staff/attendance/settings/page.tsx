import { Suspense } from "react";

import { StaffAttendanceSettingsPage } from "@/features/staff-attendance/desk/settings-page";

export default function StaffAttendanceSettingsRoute() {
  return (
    <Suspense>
      <StaffAttendanceSettingsPage />
    </Suspense>
  );
}
