import { timingsCopy as c } from "./copy/timings";
import type { DayNumbers } from "./timings-math";

/** Days as private schools here usually run them. Only a place to start. */
export const PRESETS: readonly { id: string; name: string; numbers: DayNumbers }[] = [
  { id: "morning", name: c.first.morning, numbers: { start: 390, periods: 6, min: 35, breakAfter: 3, breakMin: 15, saturday: "full", satPeriods: 3 } },
  { id: "day", name: c.first.day, numbers: { start: 645, periods: 7, min: 40, breakAfter: 4, breakMin: 30, saturday: "half", satPeriods: 4 } },
  { id: "full", name: c.first.fullDay, numbers: { start: 480, periods: 8, min: 40, breakAfter: 4, breakMin: 30, saturday: "half", satPeriods: 4 } },
];
