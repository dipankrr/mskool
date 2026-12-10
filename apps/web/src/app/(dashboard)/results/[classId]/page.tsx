import { Suspense } from "react";

import { ClassResultPage } from "@/features/exams/desk/results/class-result-page";

export default function ClassResultRoute() {
  return (
    <Suspense>
      <ClassResultPage />
    </Suspense>
  );
}
