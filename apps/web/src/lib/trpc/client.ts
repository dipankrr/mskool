"use client";

import { createTRPCReact } from "@trpc/react-query";
import { httpBatchLink, httpLink, splitLink } from "@trpc/client";
// Type-only import — this is the whole trick that keeps apps/web from
// ever bundling apps/api's server code (express, drizzle, postgres...).
// TypeScript erases this import entirely at build time.
import type { AppRouter } from "@repo/trpc";
import { env } from "@/env";

export const trpc = createTRPCReact<AppRouter>();

const apiUrl =
  typeof window === "undefined" ? env.NEXT_PUBLIC_API_URL : window.location.origin;

/**
 * Spread into a query's options to send it as a request of its own. Calls made
 * together otherwise travel as one, and none arrives before the slowest: right
 * for a form, wrong for a page of cards that should fill in as they are ready.
 */
export const ALONE = { trpc: { context: { alone: true } } } as const;

export function getTrpcClientConfig() {
  const options = {
    url: `${apiUrl}/trpc`,
    fetch(url: RequestInfo | URL | string, init?: RequestInit) {
      return fetch(url, { ...init, credentials: "include" }); // send better-auth cookie
    },
  };
  return {
    links: [
      splitLink({
        condition: (op) => op.context.alone === true,
        true: httpLink(options),
        false: httpBatchLink(options),
      }),
    ],
  };
}
