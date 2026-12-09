import { Suspense } from "react";

import { BranchesPage } from "@/features/settings/desk/branches-page";

export default function Route() {
  return (
    <Suspense>
      <BranchesPage />
    </Suspense>
  );
}
