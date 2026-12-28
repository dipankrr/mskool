import { Suspense } from "react";

import { NoticesPage } from "@/features/notices/list-page";

export default function NoticesRoute() {
  return (
    <Suspense>
      <NoticesPage />
    </Suspense>
  );
}
