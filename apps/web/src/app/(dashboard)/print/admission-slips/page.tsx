import { Suspense } from "react";

import { SlipsPage } from "@/features/print/desk/slips-page";

export default function Route() {
  return (
    <Suspense>
      <SlipsPage />
    </Suspense>
  );
}
