import { Suspense } from "react";

import { AdmissionNumbersPage } from "@/features/settings/desk/admission-numbers-page";

export default function Route() {
  return (
    <Suspense>
      <AdmissionNumbersPage />
    </Suspense>
  );
}
