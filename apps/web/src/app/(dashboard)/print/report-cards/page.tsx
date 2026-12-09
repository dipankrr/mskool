import { Suspense } from "react";

import { ReportCardsPage } from "@/features/print/desk/report-cards-page";

export default function Route() {
  return (
    <Suspense>
      <ReportCardsPage />
    </Suspense>
  );
}
