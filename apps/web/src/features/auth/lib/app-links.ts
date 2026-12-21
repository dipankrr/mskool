/**
 * Where the sign-in page sends people for the phone app. One place to change
 * them. Either can be overridden per deployment; an empty value hides that
 * button.
 *
 * - Play Store: the listing for `in.mskool.school` (closed testing as of
 *   2026-12-19, so only testers can install until production).
 * - The phone app in a browser: the Expo web build, meant for app.mskool.in
 *   (docs/DEPLOYMENT.md, "Mobile app on the web").
 */
export const PLAY_STORE_URL =
  process.env.NEXT_PUBLIC_PLAY_STORE_URL ??
  "https://play.google.com/store/apps/details?id=in.mskool.school";

export const PHONE_WEB_APP_URL = process.env.NEXT_PUBLIC_PHONE_WEB_APP_URL ?? "https://app.mskool.in";

/** app.mskool.in, for the button's second line. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
