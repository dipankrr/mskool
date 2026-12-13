import { Suspense } from "react";

import { StaffRegisterPage } from "@/features/staff-attendance/desk/register-page";

export default function StaffRegisterRoute() {
  return (
    <Suspense>
      <StaffRegisterPage />
    </Suspense>
  );
}
