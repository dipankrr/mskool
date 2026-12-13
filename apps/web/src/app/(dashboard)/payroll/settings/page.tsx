import { Suspense } from "react";

import { PaySettingsPage } from "@/features/payroll/desk/settings-page";

export default function PaySettingsRoute() {
  return (
    <Suspense>
      <PaySettingsPage />
    </Suspense>
  );
}
