"use client";

import { useEffect, useState } from "react";
import { onlineManager, QueryCache, QueryClient, QueryClientProvider, type Query } from "@tanstack/react-query";
import { trpc, getTrpcClientConfig } from "./client";
import { askHealth, connection } from "@/lib/connection";
import { isLostReply, toFriendlyError } from "@/lib/errors";

/**
 * THE ONE RETRY POLICY.
 *
 * One retry — not TanStack's default three with exponential backoff. Measured:
 * a failing list showed a loading skeleton for about seventeen seconds before
 * admitting anything was wrong, and a user reads that as a hang and reloads the
 * page, restarting the same seventeen seconds. One retry covers the genuinely
 * transient case (a dropped connection, a cold database) and then says so.
 *
 * What is retried is decided by the error mapper, not here: a permission or
 * not-found answer is final (asking again cannot change it), an expired session
 * must go to sign-in rather than spin, and only network/server failures are
 * worth another attempt. Stating this once means no query can drift into
 * retrying a 403.
 */
function queryRetry(failureCount: number, error: Error): boolean {
  const friendly = toFriendlyError(error);
  return friendly.retryable && !friendly.requiresSignIn && failureCount < 1 && connection.get() === "ok";
}

/**
 * A refresh that got no answer leaves the page as it was (ADR-130): the data is
 * still there, so an error in its place, or over a form being typed in, would
 * only take it away. It is marked stale and read again on reconnect. A failed
 * next page keeps its error, shown under the list.
 */
export function keepShown(error: unknown, query: Pick<Query<unknown, unknown>, "state" | "setState">) {
  const { data, fetchMeta } = query.state;
  if (data === undefined || fetchMeta?.fetchMore || !isLostReply(error)) return;
  query.setState({ status: "success", error: null, isInvalidated: true });
}

/** "Online" means mskool answers. Coming back reads again what is stale and what failed. */
function watchConnection(queryClient: QueryClient) {
  connection.setProbe(() => askHealth(`${window.location.origin}/health`));
  const link = () => connection.setLink(navigator.onLine, true);
  const seen = () => connection.setAwake(document.visibilityState === "visible");
  link();
  window.addEventListener("online", link);
  window.addEventListener("offline", link);
  document.addEventListener("visibilitychange", seen);
  onlineManager.setEventListener((setOnline) => connection.subscribe(() => setOnline(connection.get() === "ok")));
  const stopHealing = connection.subscribe(() => {
    if (connection.get() !== "ok") return;
    void queryClient.refetchQueries(
      { type: "active", predicate: (query) => query.state.status === "error" && isLostReply(query.state.error) },
      { cancelRefetch: false },
    );
  });
  return () => {
    window.removeEventListener("online", link);
    window.removeEventListener("offline", link);
    document.removeEventListener("visibilitychange", seen);
    stopHealing();
  };
}

export function TrpcProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({ onError: keepShown }),
        defaultOptions: {
          queries: {
            // By default a read with no internet waits, and the page shows its
            // skeleton for ever. Fail with the connection message; the
            // reconnect asks again ("always" turns that off unless asked for).
            networkMode: "always",
            refetchOnReconnect: true,
            retry: queryRetry,
            // Going back to a page within half a minute shows what it had. A save still
            // refetches at once, because it invalidates.
            staleTime: 30_000,
          },
          // By default a save pressed with no internet waits, and sends itself
          // when the internet is back: a charge landed after staff had given up
          // on it. Fail at once instead, with the connection message.
          mutations: { networkMode: "always" },
        },
      }),
  );
  const [trpcClient] = useState(() => trpc.createClient(getTrpcClientConfig()));
  useEffect(() => watchConnection(queryClient), [queryClient]);

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </trpc.Provider>
  );
}
