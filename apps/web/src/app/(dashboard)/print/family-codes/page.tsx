import { Suspense } from "react";

import { FamilyCodesPage } from "@/features/print/desk/family-codes-page";

export default function Route() {
  return (
    <Suspense>
      <FamilyCodesPage />
    </Suspense>
  );
}
