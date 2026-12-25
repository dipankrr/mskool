"use client";

import { createTRPCReact } from "@trpc/react-query";
import { httpBatchStreamLink } from "@trpc/client";
// Type-only import — this is the whole trick that keeps apps/web from
// ever bundling apps/api's server code (express, drizzle, postgres...).
// TypeScript erases this import entirely at build time.
import type { AppRouter } from "@repo/trpc";
import { env } from "@/env";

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
          return fetch(url, { ...init, credentials: "include" }); // send better-auth cookie
        },
      }),
    ],
  };
}
