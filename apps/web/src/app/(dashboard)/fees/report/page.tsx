"use client";

import { Suspense } from "react";

import { ReportPage } from "@/features/fees/desk/report/report-page";

/** One month's fee report. */
export default function FeeReportRoute() {
  return (
    <Suspense>
      <ReportPage />
    </Suspense>
  );
}
