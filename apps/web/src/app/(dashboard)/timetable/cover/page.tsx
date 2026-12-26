import { Suspense } from "react";

import { CoverPage } from "@/features/timetable/cover-page";

export default function TimetableCoverRoute() {
  return (
    <Suspense>
      <CoverPage />
    </Suspense>
  );
}
