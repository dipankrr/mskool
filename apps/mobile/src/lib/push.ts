import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";

import { PUSH_CATEGORIES } from "./push-data";
import type { PushCategory } from "./push-data";
import { withTimeout } from "./with-timeout";

/**
 * Push on this phone (plan: .kilo/plans/2026-11-09-notifications.md; native
 * module from ADR-092). Everything here is best-effort: a phone without Play
 * services, a refused permission or a dead network never blocks a screen or
 * a sign-out. The web build has no push.
 */
export const pushSupported = Platform.OS !== "web";

const TOKEN_KEY = "push.token";
const SNOOZE_KEY = "push.promptSnoozedAt";

/**
 * One Android channel per category, so a parent can mute one kind in phone
 * settings. Absences are the one that should cut through.
 */
const CHANNELS: Record<PushCategory, { name: string; high: boolean }> = {
  attendance: { name: "Attendance", high: true },
  homework: { name: "Homework", high: false },
  fees: { name: "Fees", high: false },
  results: { name: "Results", high: false },
  account: { name: "Account", high: false },
  school: { name: "School notices", high: false },
  staff: { name: "Staff", high: false },
};

let channelsReady: Promise<void> | null = null;

/** Creates the channels once per run. Android 13 asks for permission only once a channel exists. */
export function ensureChannels(): Promise<void> {
  if (Platform.OS !== "android") return Promise.resolve();
  channelsReady ??= Promise.all(
    PUSH_CATEGORIES.map((id) =>
      Notifications.setNotificationChannelAsync(id, {
        name: CHANNELS[id].name,
        importance: CHANNELS[id].high
          ? Notifications.AndroidImportance.HIGH
          : Notifications.AndroidImportance.DEFAULT,
      }),
    ),
  )
    .then(() => undefined)
    .catch(() => {
      channelsReady = null;
    });
  return channelsReady;
}

/** A push that lands while the app is open still shows its banner. Call once at boot. */
export function installForegroundHandler() {
  if (!pushSupported) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // A build without the module: no banners in the foreground, nothing else lost.
  }
}

export type PushPermission = { granted: boolean; canAskAgain: boolean };

export async function readPermission(): Promise<PushPermission | null> {
  if (!pushSupported) return null;
  try {
    const p = await Notifications.getPermissionsAsync();
    return { granted: p.granted, canAskAgain: p.canAskAgain };
  } catch {
    return null;
  }
}

/** The system prompt. Channels first, or Android 13 never shows it. */
export async function askPermission(): Promise<PushPermission | null> {
  if (!pushSupported) return null;
  try {
    await ensureChannels();
    const p = await Notifications.requestPermissionsAsync();
    notifyPushChange();
    return { granted: p.granted, canAskAgain: p.canAskAgain };
  } catch {
    return null;
  }
}

export async function readSnooze(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    const at = raw ? Number(raw) : NaN;
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

export async function snoozePrompt(now = Date.now()) {
  try {
    await AsyncStorage.setItem(SNOOZE_KEY, String(now));
  } catch {
    // Asked again next open; harmless.
  }
  notifyPushChange();
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;
}

export function appVersion(): string | undefined {
  return Constants.expoConfig?.version?.slice(0, 32);
}

/** The Expo push token, or null (no permission, no Play services, a simulator). */
export async function fetchPushToken(): Promise<string | null> {
  if (!pushSupported) return null;
  if (Platform.OS === "ios" && !Device.isDevice) return null;
  const id = projectId();
  if (!id) return null;
  try {
    await ensureChannels();
    const token = await Notifications.getExpoPushTokenAsync({ projectId: id });
    return token.data || null;
  } catch {
    return null;
  }
}

/** The token this phone last registered, so sign-out can take it back. */
export async function rememberToken(token: string) {
  try {
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Sign-out then skips the unregister; the next login's register takes the phone over.
  }
}

async function readToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

type UnregisterCall = (token: string, signal: AbortSignal) => Promise<unknown>;
let unregisterCall: UnregisterCall | null = null;

/** The root layout hands over the tRPC call (auth.ts cannot import the client). */
export function setUnregisterCall(call: UnregisterCall | null) {
  unregisterCall = call;
}

const UNREGISTER_TIMEOUT_MS = 4_000;

/**
 * Sign-out: this phone stops getting this login's pushes. Runs before the
 * server sign-out (it needs the session) and gives up after a few seconds.
 * False when the server did not hear it: the sign-out must stop there, or the
 * signed-out phone keeps getting this login's pushes.
 */
export async function unregisterThisPhone(): Promise<boolean> {
  if (!pushSupported) return true;
  let token: string | null = null;
  try {
    token = await readToken();
  } catch {
    // No stored token: nothing to take back.
  }
  const call = unregisterCall;
  if (token && call) {
    try {
      await withTimeout((signal) => call(token!, signal), UNREGISTER_TIMEOUT_MS);
    } catch {
      // The server did not hear it. Signing out now would leave this phone
      // getting the old login's pushes, so the caller stops the sign-out.
      return false;
    }
  }
  try {
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing to do.
  }
  return true;
}

/* A tiny signal: permission or snooze changed, so hooks re-read. */
const listeners = new Set<() => void>();

export function onPushChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyPushChange() {
  for (const listener of listeners) listener();
}
