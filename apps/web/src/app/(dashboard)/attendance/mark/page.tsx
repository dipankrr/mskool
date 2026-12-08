import { Suspense } from "react";

import { MarkPage } from "@/features/attendance/desk/mark/mark-page";

export default function MarkAttendanceRoute() {
  return (
    <Suspense>
      <MarkPage />
    </Suspense>
  );
}
