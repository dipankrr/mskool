import { Suspense } from "react";

import { TermsPage } from "@/features/academics/desk/terms/terms-page";

export default function TermsRoute() {
  return (
    <Suspense>
      <TermsPage />
    </Suspense>
  );
}
