import type { Metadata } from "next";
import { Suspense } from "react";

import { addManyCopy } from "@/features/students/add-many/copy";
import { SavedSheetPage } from "@/features/students/add-many/saved-page";

export const metadata: Metadata = { title: addManyCopy.title };

export default function AddManySavedRoute() {
  return (
    <Suspense>
      <SavedSheetPage />
    </Suspense>
  );
}
