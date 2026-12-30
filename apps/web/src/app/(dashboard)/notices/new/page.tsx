import { Suspense } from "react";

import { NewNoticePage } from "@/features/notices/write-page";

export default function NewNoticeRoute() {
  return (
    <Suspense>
      <NewNoticePage />
    </Suspense>
  );
}
