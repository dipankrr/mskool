import type { ComponentType } from "react";
import * as Sentry from "@sentry/react-native";
import * as Updates from "expo-updates";

import { env } from "../env";

/**
 * Crash reporting behind one small adapter (ADR-092).
 *
 * This is the only file that imports the vendor SDK. The rest of the app calls
 * `reportError`, `setCrashUser` and `crashBreadcrumb`; changing vendor means
 * rewriting this file (plus the native plugin in app.json and a store build),
 * not every call site.
 *
 * What is sent: native crashes, unhandled JS errors, and errors passed to
 * `reportError`. Nothing else: no performance tracing, no session replay, no
 * IP address or default PII. The user is identified by account id only.
 *
 * Off when no DSN is set (local dev), so a dev build never reports.
 */

let enabled = false;

/** Call once, at module load of the root layout, before `withCrashReporting`. */
export function initCrashReporting(): void {
  const dsn = env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn || enabled) return;

  Sentry.init({
    dsn,
    // "preview" and "production" builds report into separate environments.
    // Which OTA update was running is attached by the SDK's Expo context.
    environment: Updates.channel || (__DEV__ ? "development" : "unknown"),
    sendDefaultPii: false,
    tracesSampleRate: 0,
    enableAutoSessionTracking: true,
  });
  enabled = true;
}

/** Wraps the root component so render errors and native crashes are caught. */
export function withCrashReporting(Root: ComponentType): ComponentType {
  return enabled ? Sentry.wrap(Root) : Root;
}

/**
 * Report an error we caught but did not expect. Do not use for expected
 * failures the user already sees (validation, offline, a 403).
 */
export function reportError(
  error: unknown,
  context?: Record<string, string | number | boolean | null>,
): void {
  if (!enabled) return;
  Sentry.captureException(error, context ? { extra: context } : undefined);
}

/** Account id only, never name, phone or email. `null` on sign-out. */
export function setCrashUser(userId: string | null): void {
  if (!enabled) return;
  Sentry.setUser(userId ? { id: userId } : null);
}

/** A short trail of what happened before a crash. No personal data. */
export function crashBreadcrumb(
  message: string,
  data?: Record<string, string | number | boolean | null>,
): void {
  if (!enabled) return;
  Sentry.addBreadcrumb({ message, data, level: "info" });
}
