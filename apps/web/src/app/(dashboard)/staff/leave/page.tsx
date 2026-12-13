import { Suspense } from "react";

import { StaffLeavePage } from "@/features/staff-attendance/desk/leave-page";

export default function StaffLeaveRoute() {
  return (
    <Suspense>
      <StaffLeavePage />
    </Suspense>
  );
}
