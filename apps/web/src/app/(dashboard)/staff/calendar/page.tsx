import { Suspense } from "react";

import { StaffCalendarPage } from "@/features/staff-attendance/desk/calendar-page";

export default function StaffCalendarRoute() {
  return (
    <Suspense>
      <StaffCalendarPage />
    </Suspense>
  );
}
