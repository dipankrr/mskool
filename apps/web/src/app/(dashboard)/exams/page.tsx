import { Suspense } from "react";

import { ExamsPage } from "@/features/exams/desk/list/exams-page";

export default function ExamsRoute() {
  return (
    <Suspense>
      <ExamsPage />
    </Suspense>
  );
}
