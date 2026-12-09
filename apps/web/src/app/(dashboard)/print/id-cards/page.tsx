import { Suspense } from "react";

import { IdCardsPage } from "@/features/print/desk/id-cards-page";

export default function Route() {
  return (
    <Suspense>
      <IdCardsPage />
    </Suspense>
  );
}
