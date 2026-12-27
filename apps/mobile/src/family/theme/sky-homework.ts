/** Colours only the Homework screens use. Named by meaning. */
export const skyHomework = {
  /** The word at the end of a row. */
  pill: {
    todo: { bg: "#E1EBFF", fg: "#1D50D2" },
    care: { bg: "#FFEBD2", fg: "#97430A" },
    good: { bg: "#DDF6E9", fg: "#0B6A41" },
    missed: { bg: "#FDE4E0", fg: "#AE2B1C" },
    quiet: { bg: "#EDF1F7", fg: "#4F5D7A" },
  },
  pillRadius: 11,
  /** The dots under a day, on the sky and on the picked (white) day. */
  dot: {
    onSky: { done: "#FFFFFF", open: "#FFFFFF", care: "#FFC658", missed: "#FF9A8A" },
    onWhite: { done: "#1B9A5E", open: "#14213F", care: "#E07F1F", missed: "#DD3F2B" },
  },
  dayRadius: 20,
  dotRadius: 4,

  notebook: { cover: "#FFC531", paper: ["#FFFFFF", "#F3F6FC"], ring: "#C3CCDC", shade: "rgba(11, 30, 85, 0.22)", tick: "#22A568", empty: "#E3E9F4", lineDone: "#CDEBDB", line: "#C9D4E8" },
  trophy: { gold: ["#FFE58A", "#FFC73A", "#F29A0C"], dark: ["#F6A91C", "#D97A06"], base: ["#7DB4FF", "#2F6BFF"], foot: "#1C3FB0", rim: "#FFF0B8", inside: "#E08D0B", white: "#FFFFFF", bits: ["#FFC73A", "#FF7A59", "#7DB4FF"] },

  /** Photos of pages, typed answers and choices. */
  photo: { radius: 13, bg: "#E9EEF6", edge: "rgba(22, 44, 96, 0.1)", badge: "#14213F", failed: "rgba(174, 43, 28, 0.82)", viewer: "#0E1322" },
  add: { radius: 20, smallRadius: 16 },
  field: { bg: "#F1F5FB", radius: 18, focus: "#1F5AE6", placeholder: "#5E6C8C" },
  option: { bg: "#F1F5FB", on: "#1F5AE6", radius: 20 },
  picture: { radius: 22, bg: "#F1F5FB" },
  progress: { rest: "rgba(255, 255, 255, 0.28)", done: "rgba(255, 255, 255, 0.72)", on: "#FFD250" },
  answer: { right: "#1F9D61", wrong: "#DD3F2B", waiting: "#7D8AA6", wrongText: "#AE2B1C", rightText: "#0B6A41" },
  bubble: { theirs: "#EEF2F9", mine: "#1F5AE6", radius: 20, corner: 6 },
  /** The bar that writes a question, floating over the page. */
  inputShadow: "0 6px 20px -8px rgba(22, 44, 96, 0.3)",
} as const;
