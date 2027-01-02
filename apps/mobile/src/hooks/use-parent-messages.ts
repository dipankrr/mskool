import { useMemo } from "react";

import { parentMessages } from "@repo/contracts/parent-messages";
import type { ParentMessages } from "@repo/contracts/parent-messages";

import { trpc } from "../lib/trpc";
import { useActiveSchoolName, useActiveContext } from "./use-active-context";
import { usePermissions } from "./use-permissions";

/**
 * The branch's WhatsApp messages to parents, in its language and its words
 * (ADR-102, changed on the web desk). `m` is null until they arrive or when
 * they can't be read: the chat then opens empty, not in the wrong language.
 */
export function useParentMessages(): { m: ParentMessages | null; school: string } {
  const { organizationId, schoolId } = useActiveContext();
  const { has } = usePermissions();
  const school = useActiveSchoolName() ?? "";
  const q = trpc.parentMessage.get.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    { enabled: Boolean(organizationId && schoolId) && has("student:read"), staleTime: 5 * 60_000 },
  );
  const m = useMemo(() => (q.data ? parentMessages(q.data) : null), [q.data]);
  return { m, school };
}

/** Main parents of these students, by student id, for screens whose own data has no parent. */
export function useParentContacts(studentIds: readonly string[], enabled = true) {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const { has } = usePermissions();
  // A stable key, so the same students in another order don't ask again.
  const key = [...new Set(studentIds)].sort().slice(0, 500).join(",");
  const q = trpc.student.parentContacts.useQuery(
    {
      organizationId: organizationId ?? "",
      schoolId: schoolId ?? "",
      academicYearId: academicYear?.id ?? "",
      studentIds: key ? key.split(",") : [],
    },
    {
      enabled: enabled && key.length > 0 && Boolean(organizationId && schoolId && academicYear) && has("student:read"),
      staleTime: 60_000,
    },
  );
  return useMemo(() => new Map((q.data ?? []).map((c) => [c.studentId, c])), [q.data]);
}
