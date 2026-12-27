/** `amount` of `color` over white, as a solid colour. */
function onWhite(color: string, amount: number): string {
  const channel = (at: number) => Math.round(255 - (255 - parseInt(color.slice(at, at + 2), 16)) * amount);
  return `#${[1, 3, 5].map((at) => channel(at).toString(16).padStart(2, "0")).join("")}`;
}

/** One subject's colours: `main` with its lighter top, `pale` for a bar at rest, the empty outline behind it. */
const subject = (main: string, pale: string, faint: string) => ({
  main,
  top: onWhite(main, 0.84),
  pale,
  track: onWhite(faint, 0.8),
  edge: onWhite(main, 0.34),
  tile: faint,
});

/** Colours only the Exams drawings use (subjects, report card). Named by meaning. */
export const skyExams = {
  /** Any screen that shows a subject uses these, so Maths is the same blue everywhere. */
  subject: {
    maths: subject("#2B66F6", "#BCD2FF", "#EDF2FF"),
    science: subject("#1F9D61", "#A8E6C6", "#E9F8F0"),
    physics: subject("#3A5BD9", "#C3CFFA", "#ECF0FE"),
    chemistry: subject("#8A4FD8", "#D9C4F8", "#F4EDFE"),
    biology: subject("#3E9A3A", "#BDE6B4", "#EDF9EA"),
    english: subject("#D9487F", "#FFC2DA", "#FFF0F6"),
    language: subject("#D65440", "#FFC5B9", "#FFF1EE"),
    history: subject("#C77A12", "#FFDC9C", "#FFF6E4"),
    geography: subject("#1583B8", "#B0DEF5", "#E8F6FD"),
    social: subject("#B8621B", "#FAD0AB", "#FFF3E8"),
    civics: subject("#5F6FA8", "#CBD3EE", "#EFF2FB"),
    computer: subject("#33628F", "#BAD3EA", "#EBF3FA"),
    art: subject("#0E8FA8", "#A9E2EC", "#E6F8FB"),
    music: subject("#C2418F", "#F6BFE0", "#FEEFF8"),
    sport: subject("#D9651A", "#FFCDA8", "#FFF2E8"),
    moral: subject("#D4495E", "#FFC4CC", "#FFF0F2"),
    gk: subject("#A98300", "#F8E08A", "#FFF9E0"),
    evs: subject("#2A9470", "#ABE3CF", "#E8F8F2"),
    commerce: subject("#4B7B3A", "#C8E0BC", "#F0F8EC"),
    economics: subject("#2F7F9E", "#B5DBE9", "#EAF6FA"),
  },
  /** A subject with no drawing of its own: picked by its name. */
  otherSubject: [
    subject("#6A5ACD", "#CFC8F6", "#F1EFFD"),
    subject("#B4582F", "#F5CBB5", "#FEF2EC"),
    subject("#2C8C8C", "#B0E0E0", "#E9F7F7"),
    subject("#A3478F", "#EBC1E2", "#FBEFF8"),
    subject("#4F7DB8", "#C4D8F0", "#EEF4FB"),
    subject("#7C8A2C", "#DCE4AC", "#F7F9E8"),
  ],
  total: subject("#7548DB", "#D3C2FA", "#F3EEFE"),

  /** What the drawings are made of; pairs run light to dark. */
  draw: {
    white: "#FFFFFF",
    ink: "#14213F",
    green: ["#5BE3A0", "#18A868"],
    greenDark: "#0B7A4A",
    leaf: ["#7FD39A", "#3E9F6A"],
    red: ["#FF8D78", "#E8432F"],
    redDark: "#B92A1A",
    blue: ["#7DB4FF", "#2F6BFF"],
    blueDark: "#1C3FB0",
    yellow: ["#FFD766", "#FFB21E"],
    amber: "#E88B0A",
    violet: ["#C3A6FF", "#8257E6"],
    violetDark: "#6038BF",
    teal: ["#4FD0E3", "#1597B3"],
    pink: "#FF8FB4",
    glass: "#BFD0E8",
    glassLine: "#D6E3F3",
    metal: "#D3DCEB",
    wood: "#FFE7C6",
    clay: ["#FFB08A", "#EE6F45"],
    map: "#F7C873",
    mapLight: "#FFE2A6",
    river: "#4C9BFF",
    total: ["#9A74F2", "#6A3DD0"],
    slate: "#33415F",
  },

  /** The highest mark in the class. */
  star: "#F2A60D",
  rule: "#E3E5EA",
  barRadius: 13,

  /** The report card and admit card, drawn as paper on the page. */
  paper: { radius: 22, bar: 6, totalBg: "#F3F6FE", totalRadius: 9, photoBg: "#CFE3FF", photoFg: "#7E93BF", photoRadius: 10 },
  passed: "#0C7A4B",
  tick: "#1F9D61",
} as const;
