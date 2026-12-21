import { Suspense } from "react";

import { SettingsHomePage } from "@/features/settings/hub/pages";

export default function Route() {
  return (
    <Suspense>
      <SettingsHomePage />
    </Suspense>
  );
}
