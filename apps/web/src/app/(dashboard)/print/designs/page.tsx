import { Suspense } from "react";

import { DesignsPage } from "@/features/print/desk/designs-page";

export default function Route() {
  return (
    <Suspense>
      <DesignsPage />
    </Suspense>
  );
}
