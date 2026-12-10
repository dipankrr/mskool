import { Suspense } from "react";

import { ResultsPage } from "@/features/exams/desk/results/results-page";

export default function ResultsRoute() {
  return (
    <Suspense>
      <ResultsPage />
    </Suspense>
  );
}
