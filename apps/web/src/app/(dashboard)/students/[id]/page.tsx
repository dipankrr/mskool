"use client";

import { useParams } from "next/navigation";

import { StudentProfilePage } from "@/features/students/profile/profile-page";

/** One student's whole record, for the office desk. */
export default function StudentProfileRoute() {
  const params = useParams<{ id: string }>();
  return <StudentProfilePage studentId={params.id ?? ""} />;
}
