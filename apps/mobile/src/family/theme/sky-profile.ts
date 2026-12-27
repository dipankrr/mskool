/** Colours only Profile, Notifications and the sign-in pages use. Named by what they paint. */
export const skyProfile = {
  /** The child's ID card on its ribbon. */
  card: {
    radius: 30,
    head: "#FFC93C",
    headInk: "#3B2800",
    slot: "#C9890A",
    slotRadius: 5,
    foot: "#F1F5FB",
    shadow: "0 2px 4px rgba(12, 26, 72, 0.08), 0 18px 34px -16px rgba(12, 26, 72, 0.42)",
  },
  ribbon: { light: "#FF8A75", main: "#F4604A", dark: "#CF402C", clip: "#DCE3EF", clipShade: "#AEB9CC" },
  /** The coloured square behind a line icon in a row. */
  mark: {
    radius: 14,
    green: { bg: "#DDF6E9", fg: "#0B6A41" },
    blue: { bg: "#E1EBFF", fg: "#1D50D2" },
    yellow: { bg: "#FFEFC4", fg: "#7A4E00" },
    red: { bg: "#FDE4E0", fg: "#AE2B1C" },
    violet: { bg: "#EAE4FF", fg: "#4C32BC" },
  },

  bell: { body: ["#FFE58A", "#FFC73A", "#F29A0C"], dark: "#D97A06", shine: "rgba(255, 255, 255, 0.5)", wave: "rgba(255, 255, 255, 0.55)" },
  fresh: "#1F5AE6",
  dotRadius: 5,

  /** The drawings beside a sign-in step. */
  phone: { body: "#14213F", screen: ["#FFFFFF", "#E3ECFF"], line: "#B9CBF5", dot: "#1F5AE6", call: "#22A568" },
  lock: { body: ["#FFE58A", "#FFC73A", "#F29A0C"], arm: ["#F4F7FC", "#B7C2D6"], hole: "#8A5200", shine: "rgba(255, 255, 255, 0.4)" },
  code: { bg: "#F1F5FB", radius: 16, ring: "#1F5AE6", bad: "#DD3F2B" },
  step: { rest: "rgba(255, 255, 255, 0.28)", on: "#FFD250", radius: 3 },
  /** The two doors on the first screen. */
  door: { radius: 30, family: { bg: "#FFC93C", fg: "#3B2800", soft: "#5A3D00" }, staff: { bg: "#FFFFFF", fg: "#14213F", soft: "#5E6C8C" } },
} as const;
