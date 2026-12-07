"use client";

import { UserPlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PermissionGate } from "@/components/permission-gate";
import { Button } from "@/components/ui/button";
import { AdmitStudentDialog } from "@/features/students/admit-dialog";
import { deskCopy } from "@/features/students/desk-list/copy";
import { StudentsDeskList } from "@/features/students/desk-list/desk-list";
import { useActiveContext } from "@/features/session/active-context";

/**
 * STUDENTS — the web desk's list (mockup docs/design/web/prototype/web-desk.html,
 * `#students`). The list, its pickers, the side panel and the keyboard live in
 * features/students/desk-list; this page owns admitting.
 */
export default function StudentsPage() {
  const { has, writeScopeArgs } = useActiveContext();
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);

  // The branch the register will attribute an admission to. With no branch
  // chosen (a trust with several, none selected) the admit button waits —
  // asking which branch is the screen's job, not the server's guess.
  const canAdmit = has("student:create") && Boolean(writeScopeArgs());

  /**
   * Quick-action deep link (`/students?create=1`, from the sidebar and the
   * command palette): open the admit dialog once, then strip the param with
   * router.replace so refresh and Back do not re-open it. Auto-opens only when
   * the same permission that gates the Admit button is held; the param is
   * stripped either way so it never lingers as a stale instruction.
   */
  const autoOpenHandled = useRef(false);
  useEffect(() => {
    if (autoOpenHandled.current) return;
    if (!new URLSearchParams(window.location.search).has("create")) return;
    autoOpenHandled.current = true;
    router.replace("/students", { scroll: false });
    if (canAdmit) setFormOpen(true);
  }, [canAdmit, router]);

  return (
    <>
      <StudentsDeskList
        keysSuspended={formOpen}
        headerAction={
          <PermissionGate permission="student:create">
            <Button
              onClick={() => setFormOpen(true)}
              disabled={!canAdmit}
              title={canAdmit ? undefined : deskCopy.admitNeedsBranch}
            >
              <UserPlusIcon data-icon="inline-start" />
              {deskCopy.admit}
            </Button>
          </PermissionGate>
        }
      />
      <AdmitStudentDialog open={formOpen} onOpenChange={setFormOpen} />
    </>
  );
}
