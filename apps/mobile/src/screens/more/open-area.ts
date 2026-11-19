import { router } from "expo-router";

import type { AreaKey } from "./areas";

/**
 * The area More shows, kept for the life of the app, so coming back to More
 * lands on the area you left; a fresh start opens on Overview.
 */
export const moreMemory: { area: AreaKey } = { area: "overview" };

/**
 * Lands on one More area from anywhere: Home's "Exams" link, the sidebar's
 * "All exams", the old `/exams` route. The stamp makes a second link to the
 * same area count as a new ask.
 */
export function openMoreArea(area: AreaKey) {
  moreMemory.area = area;
  router.navigate({ pathname: "/more", params: { area, at: String(Date.now()) } });
}
