import { Suspense } from "react";

import { NoticePage } from "@/features/notices/notice-page";

export default function NoticeRoute() {
  return (
    <Suspense>
      <NoticePage />
    </Suspense>
  );
}
