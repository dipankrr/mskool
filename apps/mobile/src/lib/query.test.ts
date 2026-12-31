jest.mock("../env", () => ({ env: { EXPO_PUBLIC_API_URL: "http://api.test" } }));

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: () => undefined }),
  getNetworkStateAsync: async () => ({ isConnected: true, isInternetReachable: true }),
}));

import { QueryCache, QueryClient, QueryObserver, notifyManager, onlineManager } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";

import { connection } from "./connection";
import { keepShown, queryClient, wireQueryLifecycle } from "./query";

const lostReply = () => new TRPCClientError("Network request failed");
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** No clean-up timers, which would keep the test run open. */
const quiet = (config: { queryCache: QueryCache }) => new QueryClient({ ...config, defaultOptions: { queries: { gcTime: Infinity } } });

/** One query on screen that answers, then stops answering. */
async function onScreen(client: QueryClient, failure: () => Error) {
  const server = { up: true, calls: 0 };
  const observer = new QueryObserver(client, {
    queryKey: ["list"],
    retry: false,
    networkMode: "always",
    refetchOnReconnect: true,
    staleTime: 60_000,
    queryFn: async () => {
      server.calls += 1;
      if (!server.up) throw failure();
      return ["Aarav"];
    },
  });
  const stop = observer.subscribe(() => undefined);
  await tick();
  server.up = false;
  return { server, observer, stop };
}

describe("a refresh that got no answer", () => {
  it("keeps the loaded list on screen, marked stale", async () => {
    const client = quiet({ queryCache: new QueryCache({ onError: keepShown }) });
    const { observer, stop } = await onScreen(client, lostReply);
    // What a screen reads each time it is told to draw, the way useQuery listens.
    const shown: boolean[] = [];
    const off = observer.subscribe(notifyManager.batchCalls(() => shown.push(observer.getCurrentResult().isError)));
    await observer.refetch();
    await tick();
    expect(observer.getCurrentResult()).toMatchObject({ isError: false, data: ["Aarav"], isStale: true });
    expect(shown).not.toContain(true);
    off();
    stop();
  });

  it("still shows a refusal the server wrote", async () => {
    const client = quiet({ queryCache: new QueryCache({ onError: keepShown }) });
    const refusal = () => Object.assign(new TRPCClientError("no"), { data: { code: "NOT_FOUND" } });
    const { observer, stop } = await onScreen(client, refusal);
    await observer.refetch();
    expect(observer.getCurrentResult().isError).toBe(true);
    stop();
  });

  it("reads it again by itself when mskool answers", async () => {
    const unwire = wireQueryLifecycle();
    queryClient.mount();
    connection.setProbe(async () => false);
    const { server, observer, stop } = await onScreen(queryClient, lostReply);
    connection.noteLost();
    await tick();
    await observer.refetch();
    expect(onlineManager.isOnline()).toBe(false);
    const before = server.calls;
    server.up = true;
    connection.noteReply();
    await tick();
    expect(onlineManager.isOnline()).toBe(true);
    expect(server.calls).toBe(before + 1);
    stop();
    queryClient.unmount();
    queryClient.clear();
    unwire();
  });
});
