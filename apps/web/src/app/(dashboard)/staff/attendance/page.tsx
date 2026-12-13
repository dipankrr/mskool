import { Suspense } from "react";

import { StaffDayPage } from "@/features/staff-attendance/desk/day-page";

export default function StaffDayRoute() {
  return (
    <Suspense>
      <StaffDayPage />
    </Suspense>
  );
}
