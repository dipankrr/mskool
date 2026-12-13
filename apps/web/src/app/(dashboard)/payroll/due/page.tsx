import { Suspense } from "react";

import { SalaryDuePage } from "@/features/payroll/desk/due-page";

export default function SalaryDueRoute() {
  return (
    <Suspense>
      <SalaryDuePage />
    </Suspense>
  );
}
