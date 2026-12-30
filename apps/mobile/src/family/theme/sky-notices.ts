/** Colours only the notice board uses. Named by what they paint. */
export const skyNotices = {
  frame: { wood: ["#E3BC8B", "#C99A64"], edge: "#B98850", width: 9, radius: 26, shadow: "0 1px 2px rgba(22, 44, 96, 0.08), 0 12px 24px -14px rgba(22, 44, 96, 0.28)" },
  felt: { bg: "#4F8D70", edge: "#40775D", radius: 17, on: "#FFFFFF" },
  paper: { bg: "#FFFFFF", pressed: "#F7F9FD", radius: 7, shadow: "0 2px 5px rgba(16, 48, 34, 0.22)", bar: "#EDF1F7" },
  /** `light` catches the light on the pin's head, `dark` is its collar. */
  pin: {
    general: { main: "#7485A6", light: "#A9B6CF", dark: "#51617F" },
    academics: { main: "#2F6BFF", light: "#8AB0FF", dark: "#1C49C2" },
    exams: { main: "#E4483A", light: "#FF9A8A", dark: "#AE2B1C" },
    fees: { main: "#1FA567", light: "#7FDDAE", dark: "#0F7547" },
    events: { main: "#8353EA", light: "#BFA3FF", dark: "#5B35B5" },
    holidays: { main: "#F7A81B", light: "#FFD985", dark: "#B87106" },
    meetings: { main: "#14A3B5", light: "#7EDCE6", dark: "#0B7180" },
    sports: { main: "#F2701D", light: "#FFB584", dark: "#B34A08" },
    transport: { main: "#DB4B8F", light: "#FFA3CB", dark: "#9E2A62" },
  },
  pinShade: "rgba(16, 48, 34, 0.24)",
  dotRadius: 5,
  /** A message from someone else in the family. */
  family: "#E1EBFF",
} as const;
