import { Suspense } from "react";

import { OldFeesSheetPage } from "@/features/fees/desk/old/sheet-page";

/** One class's sheet of fees already paid. */
export default async function OldFeesSheetRoute({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  return (
    <Suspense>
      <OldFeesSheetPage classId={classId} />
    </Suspense>
  );
}
