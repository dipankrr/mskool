import { Suspense } from "react";

import { PersonLedgerPage } from "@/features/payroll/desk/ledger-page";

export default async function PersonLedgerRoute({ params }: { params: Promise<{ staffId: string }> }) {
  const { staffId } = await params;
  return (
    <Suspense>
      <PersonLedgerPage staffId={staffId} />
    </Suspense>
  );
}
