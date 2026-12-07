import { Suspense } from "react";

import { LedgerPage } from "@/features/fees/desk/books/ledger-page";

export default function FeesLedgerRoute() {
  return (
    <Suspense>
      <LedgerPage />
    </Suspense>
  );
}
