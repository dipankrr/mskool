"use client";

import type { ReactNode } from "react";
import type { Permission } from "@repo/authz";

import { PermissionGate } from "@/components/permission-gate";

import { feesCopy } from "./copy";

/** A fees page opened by its address by someone whose role doesn't have it. */
export function FeesGate({ permission, children }: { permission: Permission; children: ReactNode }) {
  return (
    <PermissionGate permission={permission} fallback={<p className="p-8 text-muted-foreground">{feesCopy.common.noAccess}</p>}>
      {children}
    </PermissionGate>
  );
}
