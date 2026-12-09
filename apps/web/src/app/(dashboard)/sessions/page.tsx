import { Suspense } from "react";

import { SessionsPage } from "@/features/settings/desk/sessions-page";

export default function Route() {
  return (
    <Suspense>
      <SessionsPage />
    </Suspense>
  );
}
