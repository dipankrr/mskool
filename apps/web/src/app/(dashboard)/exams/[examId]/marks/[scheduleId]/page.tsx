import { Suspense } from "react";

import { MarksPage } from "@/features/exams/desk/marks/marks-page";

export default function MarksRoute() {
  return (
    <Suspense>
      <MarksPage />
    </Suspense>
  );
}
