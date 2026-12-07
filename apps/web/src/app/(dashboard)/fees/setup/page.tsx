import { Suspense } from "react";

import { SetupPage } from "@/features/fees/desk/setup/setup-page";

export default function FeesSetupRoute() {
  return (
    <Suspense>
      <SetupPage />
    </Suspense>
  );
}
