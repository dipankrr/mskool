import { Suspense } from "react";

import { SalaryPage } from "@/features/payroll/desk/salary-page";

export default async function SalaryRoute({ params }: { params: Promise<{ staffId: string }> }) {
  const { staffId } = await params;
  return (
    <Suspense>
      <SalaryPage staffId={staffId} />
    </Suspense>
  );
}
