"use client";

import { createTRPCReact } from "@trpc/react-query";
import { httpBatchStreamLink } from "@trpc/client";
// Type-only import — this is the whole trick that keeps apps/web from
// ever bundling apps/api's server code (express, drizzle, postgres...).
// TypeScript erases this import entirely at build time.
import type { AppRouter } from "@repo/trpc";
import { env } from "@/env";
import { watched } from "@/lib/connection";

export const trpc = createTRPCReact<AppRouter>();

const apiUrl =
  typeof window === "undefined" ? env.NEXT_PUBLIC_API_URL : window.location.origin;

/**
 * Calls made together travel as one request, and each answer arrives as soon as
 * it is ready: a slow count never holds up the page beside it.
 */
export function getTrpcClientConfig() {
  return {
    links: [
      httpBatchStreamLink({
        url: `${apiUrl}/trpc`,
        fetch(url, init) {
          // Cookies: better-auth's. A call the page itself gave up on says nothing about the connection.
          return watched(fetch(url, { ...init, credentials: "include" }), () => init?.signal?.aborted === true);
        },
      }),
    ],
  };
}
