import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AppState, Linking, Platform } from "react-native";
import type { AppStateStatus } from "react-native";
import { router, usePathname } from "expo-router";
import type { Href } from "expo-router";
import * as Notifications from "expo-notifications";

import { chooseFamilyChild } from "../family/child-context";
import { queryClient } from "../lib/query";
import {
  appVersion,
  askPermission,
  fetchPushToken,
  installForegroundHandler,
  onPushChange,
  pushSupported,
  readPermission,
  readSnooze,
  rememberToken,
  setUnregisterCall,
  snoozePrompt,
} from "../lib/push";
import type { PushPermission } from "../lib/push";
import { readPushTarget, shouldOfferPrompt } from "../lib/push-data";
import type { PushTarget } from "../lib/push-data";
import { trpc } from "../lib/trpc";

/** Query keys of the two inbox lists (tanstack infinite queries, not tRPC hooks). */
export const FAMILY_INBOX_KEY = ["portal-notifications"] as const;
export const STAFF_INBOX_KEY = ["staff-notifications"] as const;

// Banners while the app is open: set before any push can land.
installForegroundHandler();

/* ── A tapped push waiting to be opened (signed out, or still booting) ── */

let pending: PushTarget | null = null;
const pendingListeners = new Set<() => void>();
const handled = new Set<string>();

function setPending(target: PushTarget | null) {
  pending = target;
  for (const listener of pendingListeners) listener();
}

function subscribePending(listener: () => void) {
  pendingListeners.add(listener);
  return () => {
    pendingListeners.delete(listener);
  };
}

function takeResponse(response: Notifications.NotificationResponse | null) {
  if (!response) return;
  const id = response.notification.request.identifier;
  if (handled.has(id)) return;
  handled.add(id);
  const target = readPushTarget(response.notification.request.content.data);
  if (target) setPending(target);
}

/** Screens where a tapped link must wait: boot, sign-in, the forced change, the staff welcome. */
const WAIT_PATHS = new Set(["/", "/login", "/change-password", "/staff-welcome"]);

/**
 * Push for the signed-in phone, mounted once in the root layout:
 * - registers this phone on every open (refreshes the server's last seen),
 *   and again when permission is given; never blocks, never shows an error;
 * - hands auth.ts the unregister call for sign-out;
 * - a push in the foreground refreshes the bell counts and inbox lists;
 * - a tap (warm or cold start) opens its link, switching the family child
 *   first; signed out, the link waits for sign-in.
 */
export function usePush({
  userId,
  ready,
  mustChangePassword,
}: {
  userId: string | null;
  /** Session and `me.get` settled. */
  ready: boolean;
  mustChangePassword: boolean;
}) {
  const utils = trpc.useUtils();
  const pathname = usePathname();

  // Sign-out's unregister rides the tRPC client (cookie attached) before the session ends.
  useEffect(() => {
    if (!pushSupported) return;
    setUnregisterCall((token, signal) => utils.client.notifications.unregisterDevice.mutate({ token }, { signal }));
    return () => setUnregisterCall(null);
  }, [utils]);

  // Register on open, on return to the app, and when permission changes.
  useEffect(() => {
    if (!pushSupported || !userId) return;
    let alive = true;
    const register = async () => {
      const permission = await readPermission();
      if (!alive || !permission?.granted) return;
      const token = await fetchPushToken();
      if (!alive || !token) return;
      await rememberToken(token);
      try {
        await utils.client.notifications.registerDevice.mutate({
          token,
          platform: Platform.OS === "ios" ? "ios" : "android",
          appVersion: appVersion(),
        });
      } catch {
        // Next open tries again.
      }
    };
    void register();
    let prev: AppStateStatus = AppState.currentState;
    const appState = AppState.addEventListener("change", (status) => {
      if (prev !== "active" && status === "active") void register();
      prev = status;
    });
    const off = onPushChange(() => void register());
    return () => {
      alive = false;
      appState.remove();
      off();
    };
  }, [userId, utils]);

  // A push while the app is open: the bells and lists catch up.
  useEffect(() => {
    if (!pushSupported) return;
    const sub = Notifications.addNotificationReceivedListener(() => {
      void utils.notifications.unreadCount.invalidate();
      void utils.portalNotifications.unseenCount.invalidate();
      void queryClient.invalidateQueries({ queryKey: FAMILY_INBOX_KEY });
      void queryClient.invalidateQueries({ queryKey: STAFF_INBOX_KEY });
    });
    return () => sub.remove();
  }, [utils]);

  // Taps: a cold start's tap, then every warm one.
  useEffect(() => {
    if (!pushSupported) return;
    try {
      takeResponse(Notifications.getLastNotificationResponse());
      Notifications.clearLastNotificationResponse();
    } catch {
      // Older module: the listener below still covers warm taps.
    }
    const sub = Notifications.addNotificationResponseReceivedListener((response) => takeResponse(response));
    return () => sub.remove();
  }, []);

  const target = useSyncExternalStore(subscribePending, () => pending, () => null);

  useEffect(() => {
    if (!target || !userId || !ready || mustChangePassword) return;
    if (WAIT_PATHS.has(pathname)) return;
    setPending(null);
    // The family app shows one child at a time: the right one first, then the screen.
    if (target.studentId && target.link.startsWith("/family")) chooseFamilyChild(target.studentId);
    // Opened from the push: the staff row is read, so the bell does not ask again.
    if (target.staffRowId) {
      utils.client.notifications.markRead
        .mutate({ ids: [target.staffRowId] })
        .then(() => {
          void utils.notifications.unreadCount.invalidate();
          void queryClient.invalidateQueries({ queryKey: STAFF_INBOX_KEY });
        })
        .catch(() => undefined);
    }
    router.push(target.link as Href);
  }, [target, userId, ready, mustChangePassword, pathname, utils]);
}

/**
 * The "Turn on notifications" card and the "Notifications are off" row.
 * `offer`: the phone can still ask and "Not now" is over a week old.
 * `blocked`: refused for good; only phone settings can change it.
 */
export function usePushPrompt() {
  const [state, setState] = useState<{ permission: PushPermission | null; offer: boolean } | null>(null);
  const [asking, setAsking] = useState(false);

  const refresh = useCallback(() => {
    void Promise.all([readPermission(), readSnooze()]).then(([permission, snoozedAt]) =>
      setState({ permission, offer: shouldOfferPrompt(permission, snoozedAt, Date.now()) }),
    );
  }, []);

  useEffect(() => {
    if (!pushSupported) return;
    refresh();
    let prev: AppStateStatus = AppState.currentState;
    // Back from phone settings: the row goes once they turned it on.
    const appState = AppState.addEventListener("change", (status) => {
      if (prev !== "active" && status === "active") refresh();
      prev = status;
    });
    const off = onPushChange(refresh);
    return () => {
      appState.remove();
      off();
    };
  }, [refresh]);

  const turnOn = useCallback(async () => {
    setAsking(true);
    try {
      const result = await askPermission();
      // Dismissed or refused, but askable: the card steps back for a week like "Not now".
      if (result && !result.granted && result.canAskAgain) await snoozePrompt();
    } finally {
      setAsking(false);
    }
  }, []);

  const notNow = useCallback(() => void snoozePrompt(), []);
  const openSettings = useCallback(() => void Linking.openSettings().catch(() => undefined), []);

  return {
    offer: state?.offer ?? false,
    /** Not allowed yet, or refused: nothing reaches this phone. */
    off: Boolean(state?.permission && !state.permission.granted),
    blocked: Boolean(state?.permission && !state.permission.granted && !state.permission.canAskAgain),
    asking,
    turnOn,
    notNow,
    openSettings,
  };
}
