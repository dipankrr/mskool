import { Suspense } from "react";

import { StaffTimesPage } from "@/features/staff-attendance/desk/times-page";

export default function StaffTimesRoute() {
  return (
    <Suspense>
      <StaffTimesPage />
    </Suspense>
  );
}
