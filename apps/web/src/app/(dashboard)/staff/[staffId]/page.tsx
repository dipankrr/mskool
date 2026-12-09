"use client";

import { useParams } from "next/navigation";

import { StaffProfilePage } from "@/features/staff/desk/staff-profile-page";

export default function StaffMemberRoute() {
  const { staffId } = useParams<{ staffId: string }>();
  return <StaffProfilePage key={staffId} staffId={staffId} />;
}
