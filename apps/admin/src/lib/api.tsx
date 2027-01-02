"use client";

import { createClient } from "@repo/auth/client";
import type { AppRouter } from "@repo/trpc";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchStreamLink, TRPCClientError } from "@trpc/client";
import { createTRPCReact } from "@trpc/react-query";
import { useState } from "react";

import { env } from "@/env";

const origin = typeof window === "undefined" ? env.NEXT_PUBLIC_API_URL : window.location.origin;

export const trpc = createTRPCReact<AppRouter>();
export const authClient = createClient(origin);

/** Signed out, signed in as someone else, or no answer: each needs a different next step. */
export function problemOf(error: unknown): "signedOut" | "notOwner" | "missing" | "noAnswer" {
  const code = error instanceof TRPCClientError ? (error.data as { code?: string } | null)?.code : undefined;
  if (code === "UNAUTHORIZED") return "signedOut";
  if (code === "FORBIDDEN") return "notOwner";
  if (code === "NOT_FOUND" || code === "BAD_REQUEST") return "missing";
  return "noAnswer";
}

/** A full page load, so nothing one login read is left for the next. */
export async function signOut() {
  await authClient.signOut().catch(() => undefined);
  window.location.assign("/login");
}

export function ApiProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: (times, error) => problemOf(error) === "noAnswer" && times < 1 },
        },
      }),
  );
  const [client] = useState(() =>
    trpc.createClient({ links: [httpBatchStreamLink({ url: `${origin}/trpc`, fetch: (url, init) => fetch(url, { ...init, credentials: "include" }) })] }),
  );
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </trpc.Provider>
  );
}
