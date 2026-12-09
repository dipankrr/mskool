import { Suspense } from "react";

import { AdmitCardsPage } from "@/features/print/desk/admit-cards-page";

export default function Route() {
  return (
    <Suspense>
      <AdmitCardsPage />
    </Suspense>
  );
}
