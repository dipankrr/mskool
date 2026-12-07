import { Suspense } from "react";

import { ReceiptsPage } from "@/features/fees/desk/books/receipts-page";

export default function FeesReceiptsRoute() {
  return (
    <Suspense>
      <ReceiptsPage />
    </Suspense>
  );
}
