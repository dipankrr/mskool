import { Suspense } from "react";

import { TeachingPage } from "@/features/academics/desk/teaching/teaching-page";

export default function TeachingRoute() {
  return (
    <Suspense>
      <TeachingPage />
    </Suspense>
  );
}
