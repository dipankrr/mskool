"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Links that land on an action, not just a page: `?create=1` opens the page's
 * form once `ready`, then drops out of the address so a reload doesn't reopen
 * it. Every other parameter (the tab, the class) stays.
 */
export function useCreateParam(ready: boolean, open: (value: string) => void) {
  const search = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const run = useRef(open);
  useEffect(() => {
    run.current = open;
  });
  useEffect(() => {
    const value = search.get("create");
    if (!value || !ready) return;
    run.current(value);
    const rest = new URLSearchParams(search.toString());
    rest.delete("create");
    router.replace(rest.size ? `${pathname}?${rest.toString()}` : pathname, { scroll: false });
  }, [search, ready, pathname, router]);
}
