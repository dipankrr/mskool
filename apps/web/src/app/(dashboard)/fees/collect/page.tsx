"use client";

import { Suspense } from "react";

import { CollectPage } from "@/features/fees/desk/collect/collect-page";
import { FeesGate } from "@/features/fees/desk/fees-gate";

/** The counter: find a student and take their fee. */
export default function CollectRoute() {
  return (
    <Suspense>
      <FeesGate permission="fee_payment:create">
        <CollectPage />
      </FeesGate>
    </Suspense>
  );
}
