import { useCallback, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { onlineManager } from "@tanstack/react-query";
import * as Device from "expo-device";
import * as Haptics from "expo-haptics";

import { useMe } from "../../hooks/use-me";
import { toFriendlyError } from "../../lib/errors";
import { newId } from "../../lib/new-id";
import { trpc } from "../../lib/trpc";
import { whereAmI } from "../../lib/where-am-i";
import type { Spot } from "../../lib/where-am-i";
import type { LocationTrouble } from "./location-help";

/**
 * "I'm here" (K2 to K9). One tap: read where the phone is, send it, and say
 * what came of it. With no network the tap is kept on this phone with its time
 * and sent by itself later; the office always looks at one of those (K8).
 */
type Tap = { tapId: string; tappedAt: string; spot: Spot; note?: string };
type Kept = Tap & { organizationId: string };
export type CheckInStep =
  | { at: "idle" }
  | { at: "finding" }
  | { at: "sending" }
  | { at: "far"; distance: number; tap: Tap }
  | { at: "trouble"; why: LocationTrouble }
  | { at: "failed"; message: string };

const PHONE_KEY = "mskool.this-phone";
const keptKey = (userId: string) => `mskool.check-in.${userId}`;
/** Where a fix is worse than this the server would refuse it (K9). */
const TOO_VAGUE = 200;

/** One id per install, so the office can tell a new phone from the usual one (K6). */
async function thisPhone(): Promise<string> {
  const known = await AsyncStorage.getItem(PHONE_KEY);
  if (known) return known;
  const made = newId();
  await AsyncStorage.setItem(PHONE_KEY, made);
  return made;
}

const phoneName = () => [Device.manufacturer, Device.modelName].filter(Boolean).join(" ").slice(0, 80) || undefined;

export function useCheckIn(organizationId: string) {
  const { me } = useMe();
  const userId = me?.user.id ?? null;
  const utils = trpc.useUtils();
  const send = trpc.staffAttendance.my.checkIn.useMutation();
  const { mutateAsync } = send;
  const [step, setStep] = useState<CheckInStep>({ at: "idle" });
  const [kept, setKept] = useState<Kept | null>(null);
  const sendingKept = useRef(false);

  const post = useCallback(
    async (tap: Tap, over: { evenIfFar?: boolean; late?: boolean }) =>
      mutateAsync({
        organizationId,
        tapId: tap.tapId,
        place: tap.spot.place,
        accuracy: tap.spot.accuracy,
        fakeLocation: tap.spot.fakeLocation,
        phoneId: await thisPhone(),
        phoneName: phoneName(),
        note: tap.note?.trim() || undefined,
        evenIfFar: over.evenIfFar,
        tappedAt: over.late ? tap.tappedAt : undefined,
      }),
    [mutateAsync, organizationId],
  );
  const refresh = useCallback(() => utils.staffAttendance.my.invalidate(), [utils]);
  const forget = useCallback(async () => {
    setKept(null);
    if (userId) await AsyncStorage.removeItem(keptKey(userId));
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    AsyncStorage.getItem(keptKey(userId))
      .then((raw) => {
        const was = raw ? (JSON.parse(raw) as Kept) : null;
        if (live && was?.organizationId === organizationId) setKept(was);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [userId, organizationId]);

  const sendKept = useCallback(async () => {
    if (!kept || sendingKept.current) return;
    sendingKept.current = true;
    try {
      await post(kept, { late: true });
      await forget();
      await refresh();
    } catch (cause) {
      const friendly = toFriendlyError(cause);
      // A refusal won't change by sending it again. Anything else waits for the next time.
      if (friendly.kind === "conflict" || friendly.kind === "notFound" || friendly.kind === "invalid") {
        await forget();
        setStep({ at: "failed", message: friendly.message });
      }
    } finally {
      sendingKept.current = false;
    }
  }, [kept, post, forget, refresh]);

  useEffect(() => {
    if (!kept) return;
    const now = setTimeout(() => onlineManager.isOnline() && void sendKept(), 0);
    const stop = onlineManager.subscribe((online) => {
      if (online) void sendKept();
    });
    return () => {
      clearTimeout(now);
      stop();
    };
  }, [kept, sendKept]);

  const deliver = async (tap: Tap, evenIfFar: boolean) => {
    setStep({ at: "sending" });
    try {
      const result = await post(tap, { evenIfFar });
      if (!result.checkIn) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        return setStep({ at: "far", distance: result.distance, tap });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refresh();
      setStep({ at: "idle" });
    } catch (cause) {
      const friendly = toFriendlyError(cause);
      if (friendly.kind === "network" && userId) {
        const held: Kept = { ...tap, organizationId };
        await AsyncStorage.setItem(keptKey(userId), JSON.stringify(held));
        setKept(held);
        return setStep({ at: "idle" });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setStep({ at: "failed", message: friendly.message });
      void refresh();
    }
  };

  const tap = async () => {
    if (step.at === "finding" || step.at === "sending") return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const tappedAt = new Date().toISOString();
    setStep({ at: "finding" });
    const found = await whereAmI().catch(() => ({ ok: false as const, why: "unsure" as const }));
    if (!found.ok) return setStep({ at: "trouble", why: found.why });
    if (found.spot.accuracy > TOO_VAGUE) return setStep({ at: "trouble", why: "unsure" });
    await deliver({ tapId: newId(), tappedAt, spot: found.spot }, false);
  };

  return {
    step,
    kept,
    tap: () => void tap(),
    sendAnyway: (note: string) => {
      if (step.at === "far") void deliver({ ...step.tap, note }, true);
    },
    sendKept: () => void sendKept(),
    close: () => setStep({ at: "idle" }),
  };
}
