/**
 * THE DESK'S LANGUAGE: ENGLISH OR BANGLA, PICKED BY EACH PERSON.
 *
 * Every copy module exports its English object and a Bangla twin, and hands
 * both to `pickCopy`. Screens keep importing `shellCopy`, `feesCopy` and so on
 * exactly as before; nothing in a component knows there are two languages.
 *
 * How the language is chosen, and why it never changes mid-page:
 *
 * - The choice lives in the `mskool-lang` cookie, set from the account menu.
 *   Switching writes the cookie and reloads, so every module is evaluated
 *   again in the new language. That is what lets copy stay plain constants
 *   (including the ones read at module level for column lists and schemas)
 *   instead of a hook in every component.
 * - Pages are static files, the same for everyone. A one-line script in the
 *   root layout copies the cookie to `<html lang>` before anything else runs.
 *   This module reads `<html lang>` when it is first evaluated in the browser,
 *   which is before any copy module, because they import it.
 * - On the server this module always says English. So when the person reads
 *   Bangla, `LanguageGate` hides that English HTML and draws the page in the
 *   browser instead. In English the HTML is used as it is.
 *
 * Numbers stay in Latin digits in Bangla (12,500, not ১২,৫০০): schools write
 * money, roll numbers and marks that way on paper, and staff type them that
 * way. Month and weekday names follow the language.
 *
 * Bangla wording rules live in `docs/design/web/bangla-copy.md`.
 */

export const LOCALES = ["en", "bn"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_COOKIE = "mskool-lang";

/** Names in their own script, so a person who cannot read the other still finds theirs. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", bn: "বাংলা" };

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "bn";
}

function detectLocale(): Locale {
  if (typeof document === "undefined") return "en";
  return isLocale(document.documentElement.lang) ? document.documentElement.lang : "en";
}

/** The language this page was loaded in. Fixed for the life of the page. */
export const locale: Locale = detectLocale();

/**
 * The tag for every `Intl` formatter and `toLocale*String` call. Bangla keeps
 * Latin digits (`-u-nu-latn`): `25 ডিসেম্বর`, `₹12,500.00`.
 */
export const intlLocale = locale === "bn" ? "bn-IN-u-nu-latn" : "en-IN";

/**
 * The Bangla twin of a copy object: the same keys and function signatures,
 * with any string in place of each English string.
 */
export type Translation<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => Translation<R>
    : T extends readonly unknown[]
      ? { readonly [K in keyof T]: Translation<T[K]> }
      : T extends object
        ? { readonly [K in keyof T]: Translation<T[K]> }
        : T;

/** The copy for this page's language. The English object's type is kept, so call sites are unchanged. */
export function pickCopy<T>(en: T, bn: Translation<T>): T {
  return (locale === "bn" ? bn : en) as T;
}

/** Save the choice for this browser and reload in it. */
export function switchLocale(next: Locale): void {
  document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 400}; samesite=lax`;
  window.location.reload();
}

/**
 * Use for `month` in Intl options in place of "short". Bangla's short month
 * names end in a visarga (অক্টোঃ, নভেঃ) that reads oddly on screen, and its
 * full names are short enough, so Bangla gets the full name.
 */
export const monthStyle: "short" | "long" = locale === "bn" ? "long" : "short";
