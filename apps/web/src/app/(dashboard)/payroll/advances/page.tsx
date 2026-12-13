import { Suspense } from "react";

import { AdvancesPage } from "@/features/payroll/desk/advances-page";

export default function AdvancesRoute() {
  return (
    <Suspense>
      <AdvancesPage />
    </Suspense>
  );
}
