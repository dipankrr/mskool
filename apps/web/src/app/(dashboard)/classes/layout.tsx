import { Suspense } from "react";

import { ClassesDesk } from "@/features/academics/desk/classes/classes-desk";

/**
 * The Classes desk lives in the layout so the class list stays mounted while
 * the open class changes with the URL (/classes and /classes/<id>).
 */
export default function ClassesLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense>
      <ClassesDesk />
      {children}
    </Suspense>
  );
}
