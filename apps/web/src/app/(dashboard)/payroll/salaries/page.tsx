import { Suspense } from "react";

import { SalariesPage } from "@/features/payroll/desk/salaries-page";

export default function SalariesRoute() {
  return (
    <Suspense>
      <SalariesPage />
    </Suspense>
  );
}
