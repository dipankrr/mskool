"use client";

import { UserPlusIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { PermissionGate } from "@/components/permission-gate";
import { Button, buttonVariants } from "@/components/ui/button";
import { deskCopy } from "@/features/students/desk-list/copy";
import { StudentsDeskList } from "@/features/students/desk-list/desk-list";
import { useActiveContext } from "@/features/session/active-context";

/**
 * STUDENTS — the web desk's list (mockup docs/design/web/prototype/web-desk.html,
 * `#students`). The list, its pickers, the side panel and the keyboard live in
 * features/students/desk-list; admitting is its own page, /students/new.
 */
export default function StudentsPage() {
  const { has, writeScopeArgs } = useActiveContext();
  const router = useRouter();

  // The branch the register will attribute an admission to. With no branch
  // chosen (a trust with several, none selected) the admit button waits.
  const canAdmit = has("student:create") && Boolean(writeScopeArgs());

  // Old deep link (`/students?create=1`): admitting moved to its own page.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("create")) router.replace("/students/new");
  }, [router]);

  return (
    <StudentsDeskList
      keysSuspended={false}
      headerAction={
        <PermissionGate permission="student:create">
          {canAdmit ? (
            <Link href="/students/new" className={buttonVariants()}>
              <UserPlusIcon data-icon="inline-start" />
              {deskCopy.admit}
            </Link>
          ) : (
            <Button disabled title={deskCopy.admitNeedsBranch}>
              <UserPlusIcon data-icon="inline-start" />
              {deskCopy.admit}
            </Button>
          )}
        </PermissionGate>
      }
    />
  );
}
