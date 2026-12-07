"use client";

import { Suspense } from "react";

import { DuesPage } from "@/features/fees/desk/dues/dues-page";

/** Who owes what, and how late. */
export default function DuesRoute() {
  return (
    <Suspense>
      <DuesPage />
    </Suspense>
  );
}
