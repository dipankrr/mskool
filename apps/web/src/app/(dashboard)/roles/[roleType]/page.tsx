"use client";

import { useParams } from "next/navigation";

import { RolesPage } from "@/features/staff/desk/roles-page";

export default function RoleRoute() {
  const { roleType } = useParams<{ roleType: string }>();
  return <RolesPage roleType={roleType} />;
}
