import { QueryCache, QueryClient, focusManager, onlineManager } from "@tanstack/react-query";
import type { Query } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";
import type { AppStateStatus } from "react-native";
import * as Network from "expo-network";

import { env } from "../env";
import { askHealth, connection } from "./connection";
import { isLostReply } from "./errors";

/**
 * A refresh that got no answer leaves what is on screen alone (ADR-130). React
 * Query would mark the query failed though its data is still there, and a
 * screen that asks `isError` first then swaps a loaded list, or a form being
 * typed in, for an error card. The data is marked stale instead, so it is read
 * again when the connection is back. A failed next page keeps its error: the
 * list offers Retry under its last row.
 */
export function keepShown(error: unknown, query: Pick<Query<unknown, unknown>, "state" | "setState">) {
  const { data, fetchMeta } = query.state;
  if (data === undefined || fetchMeta?.fetchMore || !isLostReply(error)) return;
  query.setState({ status: "success", error: null, isInvalidated: true });
}

/**
 * Server state lives here and nowhere else (Step 0, ADR-043).
 *
 * Freshness policy: `staleTime` bounds freshness, it is NOT polling — no
 * interval refetch anywhere. Foreground return + mutation invalidation is
 * the freshness policy. `me.get` refetches on foreground + after assignment
 * mutations; reference lists override staleTime to 5 min per call.
 */
export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: keepShown }),
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false, // native has no window focus; AppState drives it
      // Do not PAUSE offline reads (2026-10-19 walk): a paused query keeps
      // `isPending` forever, so a screen with no cache shows a skeleton and no
      // explanation. Attempt the request instead — it fails fast into the
      // screens' existing connection copy + Retry, and is asked again on reconnect.
      networkMode: "always",
      // "always" turns this off unless it is asked for.
      refetchOnReconnect: true,
      retry: (failureCount, error) => {
        // Known to be unreachable: say so now, the reconnect asks again.
        if (failureCount >= 1 || connection.get() !== "ok") return false;
        // 403/404/409 never succeed on retry — fail honestly instead.
        const code = (error as { data?: { code?: string } })?.data?.code;
        return (
          code !== "FORBIDDEN" && code !== "NOT_FOUND" && code !== "CONFLICT"
        );
      },
    },
    mutations: {
      // Same rule for writes: a paused offline save would sit on "Saving…"
      // and fire later, after the user thinks it failed. Fail now with the
      // connection copy instead — nothing is written behind their back.
      networkMode: "always",
    },
  },
});

/**
 * Wiring: AppState changes → focusManager and the connection watch,
 * expo-network state → the connection watch, and that → onlineManager, so
 * "online" means mskool answers, not only that there is a network. Coming back
 * refetches what is stale and what failed. Call once from the root layout
 * effect; returns cleanup for HMR/unmount.
 */
export function wireQueryLifecycle() {
  const onAppStateChange = (status: AppStateStatus) => {
    if (Platform.OS !== "web") {
      focusManager.setFocused(status === "active");
    }
    // iOS passes through "inactive" for a glance at the notifications.
    if (status !== "inactive") connection.setAwake(status === "active");
  };
  const appStateSubscription = AppState.addEventListener(
    "change",
    onAppStateChange,
  );

  connection.setProbe(() => askHealth(`${env.EXPO_PUBLIC_API_URL}/health`));

  let initialised = false;
  // `isInternetReachable` only picks the words: some networks block the
  // address Android tests with, and the app still works there.
  const onNetwork = (state: Network.NetworkState) =>
    connection.setLink(!!state.isConnected, state.isInternetReachable !== false);
  const network = Network.addNetworkStateListener((state) => {
    initialised = true;
    onNetwork(state);
  });
  Network.getNetworkStateAsync()
    .then((state) => {
      if (!initialised) onNetwork(state);
    })
    .catch(() => {
      // getNetworkStateAsync can reject on some platforms/SDK versions.
    });

  onlineManager.setEventListener((setOnline) =>
    connection.subscribe(() => setOnline(connection.get() === "ok")),
  );
  const stopHealing = connection.subscribe(() => {
    if (connection.get() !== "ok") return;
    void queryClient.refetchQueries(
      { type: "active", predicate: (query) => query.state.status === "error" && isLostReply(query.state.error) },
      { cancelRefetch: false },
    );
  });

  return () => {
    appStateSubscription.remove();
    network.remove();
    stopHealing();
  };
}
