import { Platform } from "react-native";
import * as Location from "expo-location";

/**
 * Reading where the phone is, once, when somebody taps (ADR-090). Never in the
 * background and never on opening a screen (K19).
 */
export type Spot = { place: { lat: number; lng: number }; accuracy: number; fakeLocation: boolean };
/**
 * `ask` - they said no, and can be asked again. `blocked` - only the phone's
 * settings can change it. `off` - location is switched off on the phone.
 */
export type WhereResult = { ok: true; spot: Spot } | { ok: false; why: "ask" | "blocked" | "off" | "unsure" | "web" };

/** Indoors the first fix can take a while; past this it isn't coming. */
const WAIT_MS = 15_000;
/** Good enough to stop looking for a better one. */
const SURE = 60;

const spotOf = (x: Location.LocationObject): Spot => ({
  place: { lat: x.coords.latitude, lng: x.coords.longitude },
  accuracy: Math.max(0, x.coords.accuracy ?? 9999),
  fakeLocation: x.mocked === true,
});

async function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function whereAmI(): Promise<WhereResult> {
  if (Platform.OS === "web") return { ok: false, why: "web" };
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) return { ok: false, why: permission.canAskAgain ? "ask" : "blocked" };
  if (!(await Location.hasServicesEnabledAsync())) return { ok: false, why: "off" };

  let best = await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), WAIT_MS);
  if (best && (best.coords.accuracy ?? 9999) > SURE) {
    const again = await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }), WAIT_MS / 2);
    if (again && (again.coords.accuracy ?? 9999) < (best.coords.accuracy ?? 9999)) best = again;
  }
  return best ? { ok: true, spot: spotOf(best) } : { ok: false, why: "unsure" };
}
