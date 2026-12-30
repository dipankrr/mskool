"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { authClient } from "@/lib/auth-client";

/**
 * Sends someone who is already signed in from /login to their home. It asks the
 * same API the desk relies on, so the two can't bounce a visitor back and
 * forth, and an API that doesn't answer leaves the form where it is.
 */
export function SignedInRedirect() {
  const router = useRouter();
  useEffect(() => {
    let here = true;
    void authClient
      .getSession()
      .then((res) => {
        if (here && res.data?.session) router.replace("/");
      })
      .catch(() => undefined);
    return () => {
      here = false;
    };
  }, [router]);
  return null;
}
