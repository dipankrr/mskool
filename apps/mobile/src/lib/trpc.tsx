import { useState } from "react";
import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createTRPCReact } from "@trpc/react-query";
import { httpBatchLink, httpLink, splitLink } from "@trpc/client";
import type { HTTPBatchLinkOptions } from "@trpc/client";
// Type-only import — the same boundary as apps/web: TypeScript erases this
// entirely, so server-only modules (HTTP server, data layer, drivers,
// connection strings) can never reach the native bundle. Row shapes come
// from inferRouterOutputs.
import type { AppRouter } from "@repo/trpc";

import { authClient, isWeb } from "./auth";
import { watched } from "./connection";
import { queryClient } from "./query";
import { withDeadline, API_MUTATION_TIMEOUT_MS } from "./with-timeout";
import { env } from "../env";

export const trpc = createTRPCReact<AppRouter>();

/**
 * For a slow read that nothing should wait for. Reads asked for together
 * travel as one request, which answers when the slowest is done; this one
 * goes by itself: `useQuery(input, { trpc: ALONE })`.
 */
export const ALONE = { context: { alone: true } };

const transport = {
  url: `${env.EXPO_PUBLIC_API_URL}/trpc`,
  async headers() {
    const cookies = isWeb ? "" : await authClient.getCookie();
    // Queries are GETs and React Query invalidates them on every
    // mutation. The native HTTP layer has a disk cache; without this
    // a refetch is answered from the stored body and the screen keeps
    // the pre-save value (API also sends no-store; this is the belt).
    return {
      "cache-control": "no-store",
      ...(cookies ? { Cookie: cookies } : {}),
    };
  },
  fetch(url, options) {
    // Every call carries a deadline (2026-10-18 walk finding #4): a
    // dead-zone network must fail into the screens' retry copy, not
    // spin forever. Fused with React Query's cancellation signal so
    // unmounts still abort; `release` drops the timer + listener.
    // Mutations (POST) take the longer leash — a heavy act like
    // compute or publish can honestly outlast the read bound on a
    // remote database (2026-10-27 walk finding), and a false failure
    // after real success is worse than a slower one.
    const { signal, release } = withDeadline(
      options?.signal,
      options?.method === "POST" ? API_MUTATION_TIMEOUT_MS : undefined,
    );
    // A request the screen itself gave up on says nothing about the connection.
    return watched(
      fetch(url, { ...options, credentials: isWeb ? "include" : "omit", signal }),
      () => options?.signal?.aborted === true,
    ).finally(release);
  },
} satisfies HTTPBatchLinkOptions<AppRouter["_def"]["_config"]["$types"]>;

/**
 * tRPC-over-HTTP is the only transport. Auth rides a `Cookie` header built
 * from SecureStore (`await authClient.getCookie()`), NOT
 * `credentials: "include"` — include interferes with the manually-set
 * cookies on native. On web the browser owns the cookie: no header, and
 * `credentials: "include"` instead (see isWeb in ./auth). Wire carries no superjson: timestamps arrive as
 * strings, money as decimal strings — identical to web.
 */
export function TrpcProvider({ children }: { children: ReactNode }) {
  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [
        splitLink({
          condition: (op) => op.context.alone === true,
          true: httpLink(transport),
          false: httpBatchLink(transport),
        }),
      ],
    }),
  );

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </trpc.Provider>
  );
}
