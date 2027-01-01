import { Suspense } from "react";

import { FeesGate } from "@/features/fees/desk/fees-gate";
import { SetupPage } from "@/features/fees/desk/setup/setup-page";

export default function FeesSetupRoute() {
  return (
    <Suspense>
      <FeesGate permission="fee_structure:read">
        <SetupPage />
      </FeesGate>
    </Suspense>
  );
}
