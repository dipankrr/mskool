import { Suspense } from "react";

import { LeaveTakenPage } from "@/features/staff-attendance/desk/taken-page";

export default function LeaveTakenRoute() {
  return (
    <Suspense>
      <LeaveTakenPage />
    </Suspense>
  );
}
