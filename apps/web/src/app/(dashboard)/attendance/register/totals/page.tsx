import { Suspense } from "react";

import { RegisterTotalsPage } from "@/features/attendance/desk/register/totals-page";

export default function RegisterTotalsRoute() {
  return (
    <Suspense>
      <RegisterTotalsPage />
    </Suspense>
  );
}
