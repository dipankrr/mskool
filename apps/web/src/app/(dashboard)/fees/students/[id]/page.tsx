"use client";

import { useParams } from "next/navigation";
import { Suspense } from "react";

import { StudentFeePage } from "@/features/fees/desk/student/student-fee-page";

/** One student's fees for the session: dues, payments, plan and printouts. */
export default function StudentFeeRoute() {
  const params = useParams<{ id: string }>();
  return (
    <Suspense>
      <StudentFeePage studentId={params.id ?? ""} />
    </Suspense>
  );
}
