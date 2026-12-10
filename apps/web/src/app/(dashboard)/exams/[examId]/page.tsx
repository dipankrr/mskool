import { Suspense } from "react";

import { ExamPage } from "@/features/exams/desk/exam/exam-page";

export default function ExamRoute() {
  return (
    <Suspense>
      <ExamPage />
    </Suspense>
  );
}
