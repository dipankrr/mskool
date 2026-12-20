import { Suspense } from "react";

import { RegisterImportPage } from "@/features/attendance/desk/register/import-page";

export default function RegisterImportRoute() {
  return (
    <Suspense>
      <RegisterImportPage />
    </Suspense>
  );
}
