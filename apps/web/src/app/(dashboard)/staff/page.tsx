import { Suspense } from "react";

import { StaffListPage } from "@/features/staff/desk/staff-list-page";

export default function StaffRoute() {
  return (
    <Suspense>
      <StaffListPage />
    </Suspense>
  );
}
