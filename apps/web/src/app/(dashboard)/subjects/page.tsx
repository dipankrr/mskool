import { Suspense } from "react";

import { SubjectsPage } from "@/features/academics/desk/subjects/subjects-page";

export default function SubjectsRoute() {
  return (
    <Suspense>
      <SubjectsPage />
    </Suspense>
  );
}
