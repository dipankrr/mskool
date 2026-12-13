import { Suspense } from "react";

import { PayrollHomePage } from "@/features/payroll/desk/home-page";

export default function PayrollHomeRoute() {
  return (
    <Suspense>
      <PayrollHomePage />
    </Suspense>
  );
}
