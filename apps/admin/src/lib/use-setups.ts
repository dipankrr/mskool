"use client";

import { inLanes } from "@repo/contracts/in-lanes";
import { useCallback, useEffect, useState } from "react";

import { trpc } from "./api";
import type { Setups } from "./schools";

/** Setup is the slow part, and the schools are using the same database: read two at a time. */
const LANES = 2;

export function useSetups(ids: readonly string[]) {
  const utils = trpc.useUtils();
  const [setups, setSetups] = useState<Setups>({});
  const [round, setRound] = useState(0);
  const key = ids.join(",");

  useEffect(() => {
    let stopped = false;
    void inLanes(key ? key.split(",") : [], LANES, async (schoolId) => {
      if (stopped) return;
      const read = await utils.platform.setup.fetch({ schoolId }, { staleTime: 60_000 }).catch(() => "failed" as const);
      if (!stopped) setSetups((all) => ({ ...all, [schoolId]: read }));
    });
    return () => {
      stopped = true;
    };
  }, [key, round, utils]);

  const refresh = useCallback(async () => {
    await utils.platform.setup.invalidate();
    setRound((n) => n + 1);
  }, [utils]);

  return { setups, refresh };
}
