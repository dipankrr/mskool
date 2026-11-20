import { colors } from "../../theme/brand-admin";

/**
 * Colour on the exam screens, by meaning. The Exams area's orange belongs to
 * More's Exams area itself, not to every control inside it (owner,
 * 2026-11-20): acts are the app's green, waiting things amber, done things
 * green, dates indigo, and the two ways to start an exam their own hues.
 */
export const pal = {
  /** The tappable act: Change, Add part, Open, selected chips. */
  act: { fg: colors.accentDeep, bg: colors.accentTint, solid: colors.accent },
  done: colors.tone.positive,
  wait: colors.tone.caution,
  quiet: colors.tone.neutral,
  /** Date tiles and the Fill dates card. */
  date: { fg: colors.area.calendar.fg, bg: colors.area.calendar.bg },
  copy: { fg: colors.area.fees.fg, bg: colors.area.fees.bg },
  fresh: { fg: colors.area.homework.fg, bg: colors.area.homework.bg },
} as const;
