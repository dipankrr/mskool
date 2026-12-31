import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { AppStateStatus } from "react-native";
import { Stack, usePathname } from "expo-router";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";

import { TrpcProvider, trpc } from "../lib/trpc";
import { wireQueryLifecycle } from "../lib/query";
import { ActiveContextProvider, useActiveContext } from "../hooks/use-active-context";
import { useSessionBoundary } from "../hooks/use-session-boundary";
import { useMe } from "../hooks/use-me";
import { ConnectionFrame } from "../components/connection-strip";
import { connection, useConnection } from "../lib/connection";
import { lostMessage } from "../lib/errors";
import { usePush } from "../hooks/use-push";
import { colors } from "../theme/brand-admin";
import { BootScreen } from "../screens/shell/boot-screen";
import { initCrashReporting, setCrashUser, withCrashReporting } from "../lib/crash";
import "../theme/web.css";

// Before anything renders, so a crash during boot is still reported.
initCrashReporting();
SplashScreen.preventAutoHideAsync();

// Keys must match the `fontFamily` token in theme/tokens.ts. Loaded in the
// root layout so no route renders before the face is available.
const FONTS = {
  "ClashGrotesk-Regular": require("../../assets/fonts/ClashGrotesk-Regular.ttf"),
  "ClashGrotesk-Medium": require("../../assets/fonts/ClashGrotesk-Medium.ttf"),
  "ClashGrotesk-Semibold": require("../../assets/fonts/ClashGrotesk-Semibold.ttf"),
  "ClashGrotesk-Bold": require("../../assets/fonts/ClashGrotesk-Bold.ttf"),
  "Inter-Regular": require("../../assets/fonts/Inter-Regular.ttf"),
  "Inter-Medium": require("../../assets/fonts/Inter-Medium.ttf"),
  "Inter-Semibold": require("../../assets/fonts/Inter-Semibold.ttf"),
  "Inter-Bold": require("../../assets/fonts/Inter-Bold.ttf"),
  "Caveat-Bold": require("../../assets/fonts/Caveat-Bold.ttf"),
} as const;

/** How long the still splash may stay before the waiting screen takes over. */
const SPLASH_MS = 700;

/**
 * Provider tree, outside-in: tRPC/QueryClient → active-context → session
 * boundary → routes. The hydration gate lives here (splash, then the
 * waiting screen, until session + `me.get` settle, from the phone's own copy
 * or the server) so no route ever decides on unhydrated state — deciding
 * early is what flashes the wrong shell on cold start. Route guards are
 * navigation behavior, not a security boundary: the API authorizes every
 * request server-side.
 */
function Shell() {
  const { clear } = useActiveContext();
  const {
    session,
    sessionPending,
    sessionUnknown,
    isFetched,
    isStaff,
    isFamily,
    mustChangePassword,
    refetch,
    refetchSession,
  } = useMe();
  const pathname = usePathname();
  const connectionNow = useConnection();
  const utils = trpc.useUtils();

  useSessionBoundary(clear);
  // Registers this phone for push, and opens a tapped push's screen (after sign-in if needed).
  usePush({
    userId: session?.user.id ?? null,
    ready: !sessionPending && Boolean(session) && isFetched,
    mustChangePassword,
  });

  useEffect(() => wireQueryLifecycle(), []);

  // Everything else reads itself again on reconnect; the session is not a query.
  useEffect(() => {
    if (!sessionUnknown) return;
    connection.noteLost();
    return connection.subscribe(() => {
      if (connection.get() === "ok") void refetchSession();
    });
  }, [sessionUnknown, refetchSession]);

  // Crash reports carry the account id (never name or phone), cleared on sign-out.
  const userId = session?.user.id ?? null;
  useEffect(() => setCrashUser(userId), [userId]);

  // Foreground return refetches identity so a grant/revoke surfaces without
  // waiting out the 60s staleTime (server remains authoritative regardless).
  // Mount is skipped — the initial fetch is already fresh.
  const sessionRef = useRef(session);
  // Latest-value ref for the listener without resubscribing on every session
  // change: updated post-commit, before any AppState event can run.
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  useEffect(() => {
    let prev: AppStateStatus = AppState.currentState;
    const subscription = AppState.addEventListener("change", (status) => {
      if (prev !== "active" && status === "active" && sessionRef.current) {
        void utils.me.get.invalidate();
      }
      prev = status;
    });
    return () => subscription.remove();
  }, [utils]);

  const hydrated = !sessionPending && (!session || isFetched);
  // The index route draws nothing before it sends you on, and a first Home
  // takes a moment to draw: Bookie stays until that screen is there. Only a
  // login the index keeps (no connection, no access) opens on the index.
  const moving = pathname === "/" && (!session || mustChangePassword || isStaff || isFamily);
  // Once open, never again: signing in later settles behind its own screens.
  const [opened, setOpened] = useState(false);
  if (hydrated && !moving && !opened) setOpened(true);
  useEffect(() => {
    if (opened) {
      const frame = requestAnimationFrame(() => void SplashScreen.hideAsync());
      return () => cancelAnimationFrame(frame);
    }
    // A quick open goes straight from the splash to the app.
    const timer = setTimeout(() => void SplashScreen.hideAsync(), SPLASH_MS);
    return () => clearTimeout(timer);
  }, [opened]);

  return (
    <>
      {/* The design is light-only this slice; dark content on the light canvas
          (no UIUserInterfaceStyle flip until dark mode is designed). */}
      <StatusBar style="dark" />
      {/* The waiting screen says it itself. */}
      <ConnectionFrame quiet={!opened || pathname === "/"}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.canvas },
          }}
        />
      </ConnectionFrame>
      {opened && !(sessionUnknown && pathname === "/") ? null : (
        <BootScreen
          error={sessionUnknown ? lostMessage(connectionNow) : undefined}
          onRetry={() => void (session ? refetch() : refetchSession())}
        />
      )}
    </>
  );
}

function RootLayout() {
  const [fontsLoaded] = useFonts(FONTS);
  // Splash stays up (hide is gated on hydration in Shell) until the face is
  // in, so no early screen flashes the system font.
  if (!fontsLoaded) return null;

  return (
    <TrpcProvider>
      <ActiveContextProvider>
        <Shell />
      </ActiveContextProvider>
    </TrpcProvider>
  );
}

export default withCrashReporting(RootLayout);
