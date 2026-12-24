import { Suspense } from "react";

import { TimetablePage } from "@/features/timetable/timetable-page";

export default function TimetableRoute() {
  return (
    <Suspense>
      <TimetablePage />
    </Suspense>
  );
}
