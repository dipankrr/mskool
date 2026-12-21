import { Suspense } from "react";

import { NotificationsPage } from "@/features/settings/desk/notifications-page";

export default function Route() {
  return (
    <Suspense>
      <NotificationsPage />
    </Suspense>
  );
}
