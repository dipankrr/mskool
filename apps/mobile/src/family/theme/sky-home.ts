/** Colours only the Home screen and its scene use. Named by what they paint. */
export const skyHome = {
  /** The land at the foot of the sky. */
  land: { hill: "rgba(255, 255, 255, 0.09)", town: "rgba(255, 255, 255, 0.13)", window: "#FFD98A", star: "rgba(255, 255, 255, 0.8)", cloud: "rgba(255, 255, 255, 0.26)" },

  moon: { face: "#FFEFC4", mark: "#F6DDA0" },
  sun: { face: "#FFDF7E", halo: "rgba(255, 229, 154, 0.35)" },
  bookie: { limb: ["#3F78FF", "#1D4FD6"], line: "#0E1A4F", blush: "rgba(255, 159, 192, 0.6)", shades: "#14213F", shine: "rgba(255, 255, 255, 0.35)" },
  confetti: ["#FFD250", "#FF8D78", "#FFFFFF", "#BFD6FF"],

  bag: { body: ["#FFE58A", "#FFC73A", "#F29A0C"], handle: "#C9780B", strap: "#D97A06", shine: "rgba(255, 255, 255, 0.26)", pocket: "#E88B0A", flap: "#FFD766" },
  envelope: { front: "#FFC531", fold: "#E79A10", paper: "#FFFFFF", line: "#D3DBEA", seal: "#E8432F" },
  classCard: { ribbon: "#FF6B57", card: "#FFFFFF", slot: "#C9D3E4" },
  shade: "rgba(11, 16, 48, 0.2)",
  tick: "#1FA060",

  /** The bell on the sky. */
  bell: { badge: "#FFD250", badgeFg: "#14213F", badgeRadius: 10, radius: 15 },

  /** One class in the row. Its own colours come from the subject. */
  lesson: { radius: 24, past: "#F1F4F9", pastFg: "#64708C", teacher: "#55637F", bar: "rgba(255, 255, 255, 0.3)", iconRadius: 15, tagRadius: 8, barRadius: 7 },

  /** A thing to bring, and its tick. */
  bring: { radius: 24, bg: "#F1F5FB", onBg: "#DDF6E9", box: "#C3CEE1", boxRadius: 9 },

  /** The solid tiles under the list. */
  tile: {
    radius: 30,
    green: { bg: "#12804F", fg: "#FFFFFF" },
    violet: { bg: "#5B3FD6", fg: "#FFFFFF" },
    yellow: { bg: "#FFC93C", fg: "#3B2800" },
    red: { bg: "#C23A2A", fg: "#FFFFFF" },
    blue: { bg: "#1F5AE6", fg: "#FFFFFF" },
    bar: { track: "rgba(255, 255, 255, 0.24)", fill: "#FFD250", radius: 9 },
  },
} as const;
