import { handFont, palette } from "./palette";
import { color, radius, space, tone } from "./roles";

/**
 * Layer 3 of the family theme: one block per component. A component reads
 * ONLY its own block (plus roles for text), so redesigning one component is
 * a change to one block here, or a swap of that one component file, never a
 * screen change. Keep each block small and named by what it styles.
 */
export const components = {
  screen: {
    gutter: space.xl,
    bg: color.canvas,
    wash: color.wash,
    sectionGap: space.xxl,
    statusBarBg: palette.statusBar,
  },

  header: {
    paddingTop: space.sm,
    gap: space.xs,
    titleVariant: "title",
    contextColor: color.muted,
  },

  button: {
    radius: radius.full,
    gap: space.sm,
    iconSize: 18,
    pressedScale: 0.97,
    disabledOpacity: 0.45,
    height: { lg: 54, md: 46, sm: 36 },
    paddingX: { lg: space.xxl, md: space.xl, sm: space.lg },
    variant: {
      primary: { bg: color.accent, fg: color.onAccent, border: null },
      secondary: { bg: color.surfaceMuted, fg: color.ink, border: null },
      quiet: { bg: "transparent", fg: color.ink, border: null },
    },
  },

  field: {
    height: 56,
    radius: radius.lg,
    bg: color.surfaceMuted,
    focusBorder: color.ink,
    errorBorder: tone.critical.fg,
    paddingX: space.lg,
    gap: space.xs,
    placeholder: color.faint,
    text: color.ink,
  },

  card: {
    radius: radius.xl,
    bg: color.surfaceMuted,
    /** A hairline edge. Set width to 0 for no border. */
    border: { width: 1, color: color.hairline },
    /** A card that needs attention (the next exam day). */
    highlightBorder: { width: 1.5, color: color.ink },
    padding: space.xl,
    gap: space.md,
    pressedBg: color.surfaceSunk,
  },

  row: {
    radius: radius.lg,
    bg: color.surfaceMuted,
    border: { width: 1, color: color.hairline },
    pressedBg: color.surfaceSunk,
    paddingX: space.xl,
    paddingY: space.lg,
    minHeight: 72,
    gap: space.md,
    /** Space between stacked rows. */
    stackGap: space.md,
    chevronColor: color.faint,
  },

  segment: {
    height: 52,
    padding: 5,
    radius: radius.full,
    trackBg: color.surfaceMuted,
    activeBg: color.accent,
    activeFg: color.onAccent,
    fg: color.ink,
  },

  pill: {
    radius: radius.full,
    height: 28,
    paddingX: space.md,
    gap: space.xs,
    tone,
  },

  /** The attendance month grid. Each look maps to a fill and a text colour. */
  calendar: {
    gap: 6,
    cellRadius: radius.sm,
    todayBorder: color.ink,
    look: {
      present: { bg: tone.positive.bg, fg: tone.positive.fg },
      absent: { bg: tone.critical.bg, fg: tone.critical.fg },
      late: { bg: tone.caution.bg, fg: tone.caution.fg },
      halfDay: { bg: tone.caution.bg, fg: tone.caution.fg },
      leave: { bg: tone.info.bg, fg: tone.info.fg },
      holiday: { bg: "transparent", fg: color.faint },
      notMarked: { bg: color.surfaceSunk, fg: color.muted },
      upcoming: { bg: "transparent", fg: color.muted },
      notEnrolled: { bg: "transparent", fg: color.faint },
      none: { bg: "transparent", fg: color.faint },
    },
  },

  /** The fee months strip: one chip per month, tinted by its state. */
  monthChip: {
    width: 64,
    height: 64,
    radius: radius.md,
    gap: space.sm,
    selectedBorder: color.ink,
    tone,
  },

  rank: {
    youBg: color.surface,
    youBorder: color.ink,
    medalBg: color.accent,
    medalFg: color.onAccent,
  },

  number: {
    unitColor: color.muted,
  },

  tabBar: {
    height: 68,
    radius: radius.full,
    bg: color.surface,
    padding: 6,
    margin: space.lg,
    shadow: "0 10px 30px rgba(27, 27, 26, 0.10)",
    border: color.hairline,
    activeBg: color.accent,
    activeFg: color.onAccent,
    fg: color.muted,
    iconSize: 22,
    /** The pill behind the active icon. An exact radius (half the height):
     *  Android can draw a 999 radius square when the background toggles. */
    iconPill: { width: 56, height: 32, radius: radius.md },
  },

  sheet: {
    bg: color.surface,
    radius: radius.xl,
    padding: space.xl,
    grabber: palette.stoneDeep,
  },

  skeleton: {
    // A step darker than rows: on the light wash the lighter grey read as an empty screen.
    bg: color.surfaceSunk,
    highlight: color.surfaceSunk,
    radius: radius.sm,
    pulseMs: 900,
  },

  state: {
    gap: space.md,
    paddingY: space.huge,
    mascotSize: 96,
  },

  /** Bookie's handwritten notes: short (2–5 words), never long text. */
  hand: {
    font: handFont,
    size: 24,
    lineHeight: 25,
    tilt: "-4deg",
  },

  /** A result stamp, as on Results: an edge with punched dots around a solid face. */
  stamp: {
    padding: 12,
    dot: 4,
    dotGap: 13,
    tilt: "-4deg",
    face: palette.white,
    tone: {
      coral: { face: palette.coral, edge: palette.coralEdge },
      green: { face: palette.green, edge: palette.greenEdge },
      blue: { face: palette.blue, edge: palette.blueEdge },
    },
  },

  /** A teacher's note: a sticky note in the normal face (readable when long). */
  note: {
    radius: radius.lg,
    corner: 4,
    padding: space.lg,
    tilt: "-1deg",
    look: {
      plain: { bg: palette.note, fg: palette.noteInk, muted: palette.noteMuted },
      redo: { bg: palette.coralTint, fg: palette.red, muted: palette.red },
    },
  },

  /** Homework: one colour pair per subject (picked by name), the six words, the Tonight card. */
  homework: {
    subjects: [
      { fg: palette.blue, bg: palette.blueTint },
      { fg: palette.coral, bg: palette.coralTint },
      { fg: palette.green, bg: palette.greenTint },
      { fg: palette.amber, bg: palette.amberTint },
      { fg: palette.grape, bg: palette.grapeTint },
    ],
    tile: { size: 46, radius: radius.md, icon: 24 },
    word: {
      to_do: { fg: palette.ink, bg: palette.white, border: palette.ink },
      sent: { fg: palette.blue, bg: palette.blueTint, border: null },
      done: { fg: palette.green, bg: palette.greenTint, border: null },
      late: { fg: palette.amber, bg: palette.amberTint, border: null },
      checked: { fg: palette.green, bg: palette.greenTint, border: null },
      redo: { fg: palette.white, bg: palette.coral, border: null },
      missed: { fg: palette.slate, bg: palette.slateTint, border: null },
      with_teacher: { fg: palette.amber, bg: palette.amberTint, border: null },
      over: { fg: palette.slate, bg: palette.slateTint, border: null },
    },
    tonight: {
      bg: palette.ink,
      fg: palette.white,
      muted: "rgba(255, 255, 255, 0.72)",
      dot: "rgba(255, 255, 255, 0.18)",
      dotOn: palette.white,
      radius: radius.xl,
    },
    /** Rows that are finished are outlined, not filled. */
    doneRow: { bg: "transparent", border: palette.stoneDeep },
    howTo: { border: "rgba(27, 27, 26, 0.22)" },
    tick: { size: 168, on: palette.green, off: palette.stone, fg: palette.white, border: "rgba(27, 27, 26, 0.2)" },
    option: { radius: radius.lg, height: 60, bg: palette.stone, on: palette.blue, onFg: palette.white, right: palette.greenTint, rightEdge: palette.green, wrong: palette.coralTint, wrongEdge: palette.coral },
    bubble: { mine: palette.ink, mineFg: palette.white, teacher: palette.blueTint, other: palette.stone, radius: radius.lg, corner: 4 },
    photo: { radius: radius.sm },
  },

  /** Home, the evening loop: Bookie's line, tonight's list, the bag, tomorrow, today's timeline. */
  home: {
    mascot: 92,
    hand: 30,
    avatar: { size: 36, bg: palette.coral, fg: palette.white },
    progress: { height: 8, track: color.surfaceSunk, fill: color.accent, full: tone.positive.fg },
    tick: { size: 30, border: color.ink, on: tone.positive.fg, fg: palette.white },
    action: { height: 34, bg: color.accent, fg: color.onAccent },
    bag: {
      height: 46,
      tick: 26,
      bg: color.surface,
      border: color.hairline,
      onBg: tone.positive.bg,
      onBorder: palette.greenEdge,
      onFg: tone.positive.fg,
    },
    empty: { border: palette.faint, radius: radius.lg },
    tomorrow: {
      radius: radius.xl,
      look: {
        plain: { bg: color.surfaceMuted, border: color.hairline, fg: color.ink },
        exam: { bg: palette.coralTint, border: palette.coralEdge, fg: palette.red },
        off: { bg: palette.blueTint, border: palette.blueEdge, fg: palette.blue },
      },
      /** A subject as a small flat character: two eyes on its colour. */
      face: { height: 40, radius: 13, eye: palette.ink, eyeWidth: 7, eyeHeight: 9, eyeGap: 5 },
    },
    timeline: {
      line: palette.stoneDeep,
      lineWidth: 2,
      dot: 14,
      ring: palette.white,
      indent: 28,
      neutral: palette.faint,
    },
  },

  /** The bell on Home and the inbox behind it: a quiet count, and new rows lifted a little. */
  inbox: {
    bell: { size: 36, bg: color.surfaceMuted, border: color.hairline, fg: color.ink, icon: 20 },
    badge: { height: 20, minWidth: 20, bg: palette.coral, fg: palette.white, ring: palette.white },
    mark: 40,
    category: {
      attendance: tone.caution,
      homework: tone.info,
      fees: tone.positive,
      results: { fg: palette.red, bg: palette.coralTint },
      account: tone.neutral,
      school: tone.neutral,
      staff: tone.neutral,
    },
    fresh: { bg: palette.blueTint, border: palette.blueEdge, dot: palette.blue },
    dot: 8,
  },

  /** Family Fees: the "to pay now" card, the session's month grid, a payment's mark. */
  fees: {
    mascot: 76,
    hero: {
      radius: radius.xl,
      look: {
        overdue: { bg: palette.coralTint, border: palette.coralEdge, fg: palette.red },
        due: { bg: color.surfaceMuted, border: color.hairline, fg: color.ink },
        clear: { bg: tone.positive.bg, border: palette.greenEdge, fg: tone.positive.fg },
        yearPaid: { bg: tone.positive.bg, border: palette.greenEdge, fg: tone.positive.fg },
      },
    },
    month: {
      perRow: 6,
      height: 60,
      radius: radius.md,
      gap: space.sm,
      mark: 16,
      selectedBorder: color.ink,
      noneBorder: color.hairline,
      tone,
    },
    payment: { size: 40, tone },
  },

  /**
   * The first screen before sign-in: a soft colour wash up top, a Bookie-blue
   * stage below, and two role cards built like Bookie (a light face on a
   * darker page edge that the card presses into).
   */
  welcome: {
    wash: [
      "radial-gradient(70% 30% at 0% 4%, rgba(47, 107, 255, 0.28), rgba(47, 107, 255, 0) 100%)",
      "radial-gradient(66% 28% at 108% 18%, rgba(242, 112, 90, 0.30), rgba(242, 112, 90, 0) 100%)",
      "radial-gradient(84% 26% at 70% 52%, rgba(255, 214, 107, 0.35), rgba(255, 214, 107, 0) 100%)",
      `linear-gradient(180deg, ${palette.washTop} 0%, ${palette.cream} 60%, ${palette.washBottom} 100%)`,
    ].join(", "),
    accent: palette.bookie.body,
    headline: { size: 52, tracking: -2 },
    stage: { bg: palette.bookie.body, radius: 36, ask: palette.stageLabel },
    bubble: { bg: palette.note, fg: palette.noteInk, radius: radius.md, tilt: "5deg" },
    /** Bookie's width by screen height: tall, medium, short phones. */
    mascot: { tall: 310, medium: 270, short: 220 },
    /** How much of Bookie stands above the stage's top edge. */
    mascotAbove: 0.78,
    card: {
      radius: 22,
      face: `linear-gradient(180deg, ${palette.white} 0%, ${palette.blueTint} 100%)`,
      rim: "rgba(255, 255, 255, 0.9)",
      edge: palette.bookie.depth,
      edgeHeight: 4,
      shadow: "0 10px 18px rgba(14, 26, 79, 0.22)",
      minHeight: 76,
      icon: { size: 48, radius: radius.md },
      go: { size: 32, bg: palette.ink, fg: palette.white },
      family: { fg: palette.coral, bg: palette.coralTint },
      staff: { fg: palette.blue, bg: palette.blueTint },
    },
  },

  mascot: {
    body: palette.bookie.body,
    depth: palette.bookie.depth,
    ink: palette.bookie.ink,
    white: palette.bookie.white,
  },
} as const;
