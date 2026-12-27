/** Colours only the Fees screen and its drawings use. Named by what they paint. */
export const skyFees = {
  /** The fee card: its rules, a month to pay now, a late one. */
  grid: "#DCE5F3",
  gridRadius: 20,
  cell: { due: "#F3F7FF", late: "#FFF8EF" },
  dueDot: { due: "#2B62EC", late: "#C75F0D" },
  waitingRing: "#A9B8D3",
  /** The strip at the foot of a bill, under the dashed line. */
  stub: "#F6F9FE",
  dash: "#CBD6EA",

  /** The round rubber stamps. */
  tick: { fill: "#E2F6EB", ring: "#1E9A60", mark: "#148250" },
  paid: { paper: "#FFFFFF", ink: "#0C7A4B" },

  /** The page from a calendar, on the sky. */
  page: { paper: ["#FFFFFF", "#F1F4FA"], head: "#FFC531", headInk: "#6B4300", shade: "rgba(11, 16, 48, 0.2)", alert: "#DD3F2B", good: "#1FA060" },

  /** What the small drawings are made of. */
  draw: {
    white: "#FFFFFF",
    ink: "#14213F",
    blue: "#2B62EC",
    blueDark: "#1F2C4D",
    blueLine: "#8FB0F5",
    blueEdge: "#B9CDF6",
    blueShade: "#9DB9F2",
    bluePale: "#EAF1FF",
    glass: "#D7EAFF",
    pane: "#8FB9F5",
    yellow: "#FFC531",
    amber: "#E79A10",
    green: "#22A565",
    greenLight: "#3DBE82",
    greenDark: "#14794C",
    greenPale: "#DDF6E9",
    note: "#2FB277",
    noteEdge: "#BDEBD3",
    red: "#E8432F",
    redDark: "#B92A1A",
    violet: "#6C50E4",
    violetPale: "#E9E3FF",
    orange: "#F08A24",
    orangeDark: "#C96A0E",
    wall: "#FFE3C2",
    wallLight: "#FFF3E2",
    wood: "#8A5A3A",
    grey: "#C9D3E4",
    greyDark: "#2A3554",
  },
  month: {
    calm: { back: "#B9CDF6", paper: "#EEF4FF", head: "#2B62EC" },
    late: { back: "#F2B27A", paper: "#FFF4E8", head: "#D96A14" },
  },
} as const;
