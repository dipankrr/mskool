/**
 * CHECKING IN ON A PHONE, THE RULES (ADR-090). Pure. Numbers like K5 are the
 * rows of docs/design/staff-pay-rules.md.
 */

export type Spot = { lat: number; lng: number };

/** A phone indoors is easily 20 to 50 m off, so that much is forgiven, never more. */
const FORGIVEN = 50;
/** Worse than this and the phone doesn't know where it is (K9). */
export const MAX_ACCURACY = 200;
/** A tap that arrives this long after it was made was kept on the phone (K8). */
export const SENT_LATER_AFTER_MS = 2 * 60_000;
/** Longer than any start a school has. Also the most a late mark can hold. */
const MAX_LATE = 600;

const EARTH = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Metres between two places, along the ground. */
export function metresBetween(a: Spot, b: Spot): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h))));
}

export const isAtSchool = (distance: number, accuracy: number, radius: number): boolean => distance - Math.min(accuracy, FORGIVEN) <= radius;

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });

/** The school's date when they tapped. */
export const dayOfTap = (at: Date): string => DAY.format(at);

const minutesOf = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** Minutes late, counted from the start itself, or null when inside the spare minutes (K10). */
export function lateBy(at: Date, startsAt: string, spare: number): number | null {
  const late = minutesOf(CLOCK.format(at)) - minutesOf(startsAt);
  return late > spare ? Math.min(late, MAX_LATE) : null;
}

export type CheckInReason = "far" | "new_phone" | "shared_phone" | "fake_location" | "sent_later" | "day_off" | "on_leave";

/** Everything the office should know before saying yes. Empty = it looks right. */
export function reasonsFor(tap: {
  distance: number;
  accuracy: number;
  radius: number;
  /** The phone on record, or null before the first check-in. */
  knownPhone: string | null;
  phoneId: string;
  usedByAnother: boolean;
  fakeLocation: boolean;
  sentLater: boolean;
  day: "off" | "leave" | "working";
}): CheckInReason[] {
  return [
    !isAtSchool(tap.distance, tap.accuracy, tap.radius) && ("far" as const),
    tap.usedByAnother && ("shared_phone" as const),
    !tap.usedByAnother && tap.knownPhone !== null && tap.knownPhone !== tap.phoneId && ("new_phone" as const),
    tap.fakeLocation && ("fake_location" as const),
    tap.sentLater && ("sent_later" as const),
    tap.day === "off" && ("day_off" as const),
    tap.day === "leave" && ("on_leave" as const),
  ].filter((r) => r !== false);
}
