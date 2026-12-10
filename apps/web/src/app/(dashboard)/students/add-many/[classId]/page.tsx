import type { Metadata } from "next";
import { Suspense } from "react";

import { addManyCopy } from "@/features/students/add-many/copy";
import { DraftSheetPage } from "@/features/students/add-many/sheet-page";

export const metadata: Metadata = { title: addManyCopy.title };

export default function AddManySheetRoute() {
  return (
    <Suspense>
      <DraftSheetPage />
    </Suspense>
  );
}
