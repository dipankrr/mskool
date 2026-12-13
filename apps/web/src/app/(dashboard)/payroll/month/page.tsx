import { Suspense } from "react";

import { PayMonthPage } from "@/features/payroll/desk/month-page";

export default function PayMonthRoute() {
  return (
    <Suspense>
      <PayMonthPage />
    </Suspense>
  );
}
