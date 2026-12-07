"use client";

import { Suspense } from "react";

import { CollectPage } from "@/features/fees/desk/collect/collect-page";

/** The counter: find a student and take their fee. */
export default function CollectRoute() {
  return (
    <Suspense>
      <CollectPage />
    </Suspense>
  );
}
