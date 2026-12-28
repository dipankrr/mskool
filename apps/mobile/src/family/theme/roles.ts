import { palette, radii } from "./palette";

/**
 * Layer 2 of the family theme: what a value MEANS. Components and blocks in
 * `components.ts` read these, never the palette.
 */

export const color = {
  /** Behind everything. */
  canvas: palette.white,
  /** Raised things on the canvas: tab bar, sheets. */
  surface: palette.white,
  /** Rows, cards, segment tracks. */
  surfaceMuted: palette.stone,
  /** Pressed rows and skeleton bars. */
  surfaceSunk: palette.stoneDeep,
  ink: palette.ink,
  inkSoft: palette.inkSoft,
  muted: palette.muted,
  faint: palette.faint,
  hairline: palette.hairline,
  scrim: palette.scrim,
  /** Primary actions and the active state. */
  accent: palette.ink,
  onAccent: palette.white,
  /** One warm highlight, used sparingly. */
  highlight: palette.coral,
  /** Screen background wash; `null` means flat canvas. */
  wash: `linear-gradient(180deg, ${palette.washTop} 0%, ${palette.washMid} 42%, ${palette.washBottom} 100%)` as
    | string
    | null,
} as const;

/** Status meaning. Domain states (present, overdue…) map to these in screens. */
export const tone = {
  positive: { fg: palette.green, bg: palette.greenTint },
  caution: { fg: palette.amber, bg: palette.amberTint },
  critical: { fg: palette.red, bg: palette.redTint },
  info: { fg: palette.blue, bg: palette.blueTint },
  neutral: { fg: palette.slate, bg: palette.slateTint },
} as const;

export type Tone = keyof typeof tone;

/** 4-pt grid. */
export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const radius = radii;

/** Text styles by purpose. `font` names a weight; the script picks the file. */
export const type = {
  display: { size: 40, font: "bold", tracking: -1.6, leading: "tight" },
  title: { size: 28, font: "bold", tracking: -0.9, leading: "tight" },
  heading: { size: 20, font: "bold", tracking: -0.4, leading: "tight" },
  label: { size: 16, font: "semibold", tracking: -0.2, leading: "normal" },
  body: { size: 16, font: "regular", tracking: 0, leading: "normal" },
  bodyStrong: { size: 16, font: "semibold", tracking: 0, leading: "normal" },
  meta: { size: 14, font: "medium", tracking: 0, leading: "normal" },
  caption: { size: 12, font: "semibold", tracking: 0.6, leading: "normal" },
  number: { size: 32, font: "bold", tracking: -1, leading: "tight" },
  numberHero: { size: 56, font: "bold", tracking: -2.4, leading: "tight" },
  // The new look (`sky.ts`), all in Inter. One job each, so a screen reads the
  // same everywhere. On one card use at most three of them.
  //   skyNumber     the one big figure on the sky (87%)
  //   skyWord       the one big word or amount on the sky; skyWordSmall when it is long
  //   skyFigure     a second figure on the sky, or a card's main figure
  //   skyTitle      the screen's name or chooser, a sheet's title
  //   skyCount      figures in tiles and totals
  //   skyHeading    a card's or section's heading
  //   skyRowStrong  a row's amount, mark or chosen name
  //   skyRow        a row's name, body text on the sky
  //   skyRead       a letter to be read: a notice's words, set open
  //   skyNoteStrong small emphasis: buttons, pills, links
  //   skyNote       the quiet second line
  //   skySmall      labels under or over a figure
  //   skyTiny       labels inside tiles and drawings only
  // Bold is for figures and headings; a row's name is medium, its value semibold.
  skyNumber: { size: 72, font: "skyBold", tracking: -3.4, leading: "tight" },
  skyWord: { size: 50, font: "skyBold", tracking: -1.8, leading: "tight" },
  skyWordSmall: { size: 36, font: "skyBold", tracking: -1.3, leading: "tight" },
  skyFigure: { size: 32, font: "skyBold", tracking: -1.4, leading: "tight" },
  skyTitle: { size: 26, font: "skyBold", tracking: -0.9, leading: "normal" },
  skyCount: { size: 24, font: "skyBold", tracking: -0.9, leading: "normal" },
  skyHeading: { size: 19, font: "skyBold", tracking: -0.5, leading: "normal" },
  skyRowStrong: { size: 17, font: "skySemibold", tracking: -0.35, leading: "normal" },
  skyRow: { size: 17, font: "skyMedium", tracking: -0.35, leading: "normal" },
  skyRead: { size: 17, font: "skyRegular", tracking: -0.15, leading: "open" },
  skyNoteStrong: { size: 15, font: "skySemibold", tracking: -0.15, leading: "normal" },
  skyNote: { size: 15, font: "skyRegular", tracking: -0.1, leading: "normal" },
  skySmall: { size: 13.5, font: "skyMedium", tracking: -0.1, leading: "normal" },
  skyTiny: { size: 12, font: "skySemibold", tracking: -0.1, leading: "normal" },
} as const;

export type TypeVariant = keyof typeof type;
export type FontWeightName =
  | "regular"
  | "medium"
  | "semibold"
  | "bold"
  | "skyRegular"
  | "skyMedium"
  | "skySemibold"
  | "skyBold";

/** Motion: one place to tune how the family side feels. */
export const motion = {
  pressScale: 0.97,
  quick: 140,
  base: 220,
  slow: 360,
  /** Delay between rows appearing in a list. */
  stagger: 40,
  /** Rows only stagger this many; the rest appear with the last. */
  staggerMax: 8,
  /** How far an entering item rises, in points. */
  rise: 8,
  countUp: 700,
  spring: { damping: 18, stiffness: 220, mass: 1 },
} as const;

/** Touch floors. */
export const touch = {
  min: 44,
  row: 64,
} as const;
