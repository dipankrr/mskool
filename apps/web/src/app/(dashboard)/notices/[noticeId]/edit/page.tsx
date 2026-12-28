import { Suspense } from "react";

import { EditNoticePage } from "@/features/notices/write-page";

export default function EditNoticeRoute() {
  return (
    <Suspense>
      <EditNoticePage />
    </Suspense>
  );
}
