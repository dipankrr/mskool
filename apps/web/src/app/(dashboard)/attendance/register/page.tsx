import { Suspense } from "react";

import { RegisterPage } from "@/features/attendance/desk/register/register-page";

export default function RegisterRoute() {
  return (
    <Suspense>
      <RegisterPage />
    </Suspense>
  );
}
