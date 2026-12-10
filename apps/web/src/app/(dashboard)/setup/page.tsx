import { Suspense } from "react";

import { SetupHubPage } from "@/features/setup/hub/hub-page";

export default function SetupRoute() {
  return (
    <Suspense>
      <SetupHubPage />
    </Suspense>
  );
}
