import { Suspense } from "react";

import { ExamSetupPage } from "@/features/exams/desk/setup/setup-page";

export default function ExamSetupRoute() {
  return (
    <Suspense>
      <ExamSetupPage />
    </Suspense>
  );
}
