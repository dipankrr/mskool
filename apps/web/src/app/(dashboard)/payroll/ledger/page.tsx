import { Suspense } from "react";

import { PayLedgerPage } from "@/features/payroll/desk/ledger-page";

export default function PayLedgerRoute() {
  return (
    <Suspense>
      <PayLedgerPage />
    </Suspense>
  );
}
