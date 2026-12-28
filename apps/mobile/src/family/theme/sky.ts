import { skyExams } from "./sky-exams";
import { skyFees } from "./sky-fees";
import { skyHome } from "./sky-home";
import { skyHomework } from "./sky-homework";
import { skyNotices } from "./sky-notices";
import { skyProfile } from "./sky-profile";

/**
 * The new family look (2026-12, from `docs/design/mobile/prototype/*-v5.html`):
 * a coloured sky on top that says one thing, white cards over a pale ground.
 * Screens move to it one at a time; until the last one has, it lives beside
 * the older blocks in `components.ts`. Colours are named by meaning.
 */

const ink = "#14213F";
const soft = "#5E6C8C";
const ground = "#F1F5FB";
const line = "#E9EEF6";
const white = "#FFFFFF";

export const sky = {
  /** Colours only one of the screens uses. */
  fees: skyFees,
  exams: skyExams,
  homework: skyHomework,
  home: skyHome,
  profile: skyProfile,
  notices: skyNotices,

  ink,
  soft,
  ground,
  /** The ground colour, see-through: for fades over content. */
  groundClear: "rgba(241, 245, 251, 0)",
  line,
  white,
  /** Text on the sky that is not the main thing. */
  onSkySoft: "rgba(255, 255, 255, 0.92)",
  /** Clouds, and the lighter foot of the sky. */
  cloud: "rgba(255, 255, 255, 0.07)",
  /** Buttons and tracks set into the sky. */
  inset: "rgba(8, 16, 60, 0.24)",
  scrim: "rgba(12, 16, 34, 0.32)",

  /** `top` is the sky; `soft`/`softFg` is a quiet button in the same hue. */
  hue: {
    blue: { top: "#2660E9", fg: "#1D50D2", tint: "#E7EEFD" },
    green: { top: "#107F4D", fg: "#0C7A4B", tint: "#E3F4EB" },
    red: { top: "#C33A2A", fg: "#B02E20", tint: "#FBE9E6" },
    orange: { top: "#B4530F", fg: "#9A4508", tint: "#FFF0E2" },
    violet: { top: "#5B3FD6", fg: "#4C32BC", tint: "#EEEAFC" },
  },

  card: {
    radius: 28,
    bg: white,
    pressedBg: "#F7F9FD",
    shadow: "0 1px 2px rgba(22, 44, 96, 0.04), 0 10px 24px -12px rgba(22, 44, 96, 0.16)",
  },

  /** A day's mark, everywhere it shows: cell fill, dot, pill. */
  day: {
    present: { fill: white, on: ink, dot: "#22A568", pillBg: "#DDF6E9", pillFg: "#0B6A41" },
    late: { fill: "#FFC658", on: "#3D2600", dot: "#FFB020", pillBg: "#FFEFCB", pillFg: "#7A4E00" },
    halfDay: { fill: "#FFC658", on: "#3D2600", dot: "#FFB020", pillBg: "#FFEFCB", pillFg: "#7A4E00" },
    absent: { fill: "#E9503C", on: white, dot: "#E9503C", pillBg: "#FDE4E0", pillFg: "#AE2B1C" },
    leave: { fill: "#4A82F5", on: white, dot: "#4A82F5", pillBg: "#E1EBFF", pillFg: "#1D50D2" },
    holiday: { fill: "#F5F8FC", on: "#6B7896", dot: "#C9D3E3", pillBg: "#EDF1F7", pillFg: "#4B5876" },
    notMarked: { fill: white, on: soft, dot: "#9AA6BF", pillBg: "#EDF1F7", pillFg: "#4B5876" },
    upcoming: { fill: white, on: ink, dot: "#C9D3E3", pillBg: "#EDF1F7", pillFg: "#4B5876" },
    notEnrolled: { fill: "#F5F8FC", on: "#A9B4CA", dot: "#C9D3E3", pillBg: "#EDF1F7", pillFg: "#4B5876" },
    none: { fill: "#F5F8FC", on: "#6B7896", dot: "#C9D3E3", pillBg: "#EDF1F7", pillFg: "#4B5876" },
  },

  calendar: {
    grid: "#E6ECF5",
    cellHeight: 55,
    todayBg: "#14804E",
    todayBgAbsent: white,
    todayFgAbsent: "#C23322",
    ring: { light: "#FFFFFF", mid: "#C9CFDB", dark: "#AEB6C6", hole: "#DDE1E9" },
  },

  /** A count of nothing, and its tile. */
  zero: "#8C98B2",
  zeroBg: "#F4F6FA",

  /** First, second, third: a glass column that fades into the card. */
  podium: [
    { top: "#6A3DFF", lid: "#8E63FF", body: "#8450FF", ring: "#7B45FF", fg: white, height: 158 },
    { top: "#FF7A00", lid: "#FFA23D", body: "#FF9A2B", ring: "#FF9100", fg: "#7A3F00", height: 126 },
    { top: "#4C7DFF", lid: "#5CB4FF", body: "#4FAEFA", ring: "#1E9DF0", fg: "#124C86", height: 112 },
  ],
  podiumEdge: "rgba(255, 255, 255, 0.45)",
  you: { bg: "#0F7A49", fg: white, radius: 20 },

  /** Letter avatars: one pair per child, picked by name. */
  avatar: [
    { bg: "#D9F2E3", fg: "#14613A" },
    { bg: "#FFE3D3", fg: "#9A4316" },
    { bg: "#E9DFFF", fg: "#5B35B5" },
    { bg: "#DCE8FF", fg: "#1F4FC4" },
    { bg: "#FFEFC4", fg: "#7A5200" },
    { bg: "#FFDDE8", fg: "#A02A58" },
  ],

  flame: { outer: ["#FFC04A", "#F4562B"], inner: ["#FFF6C9", "#FFD250"], number: "#5A2300" },
  laurel: ["#FFDC6B", "#FFB21F"],
  ring: { track: "#FFE9CF", fill: "#F9861F" },
  medal: {
    orange: ["#FFC24D", "#F58A1F", "#D96A12"],
    green: ["#5FD598", "#22A565", "#177A49"],
    blue: ["#7DB1FF", "#2F6BFF", "#1C4BC8"],
    violet: ["#C3A6FF", "#8257E6", "#6038BF"],
  },
  medalShine: "rgba(255, 255, 255, 0.55)",

  /** Buttons on cards and sheets (`blue`, `soft`) and on the sky (`onSky`). */
  button: {
    blue: { bg: "#1F5AE6", fg: white },
    soft: { bg: "#E7EEFD", fg: "#1D50D2" },
    onSky: { bg: white, fg: ink },
    height: 50,
    radius: 17,
  },
  calendarPage: { red: ["#FF6B57", "#E8432F"], yellow: ["#FFD262", "#F8BC34"], paper: ["#FFFFFF", "#EEF2F9"], edge: "#CDD6E6", ring: "#E3E8F1", yellowInk: "#5A3D00" },
  sheet: { bg: white, grabber: "#D5DCE8", radius: 30 },

  segment: { height: 42, padding: 3, radius: 15, thumbRadius: 12 },
  round: { button: 14, pill: 10, menu: 22, menuRow: 16, dateTile: 9 },
  menuShadow: "0 18px 44px -12px rgba(12, 16, 34, 0.45)",

  tabBar: {
    bg: white,
    active: "#1F5AE6",
    fg: "#5E6C8C",
    shadow: "0 10px 28px -8px rgba(22, 44, 96, 0.28)",
  },
} as const;

export type SkyHue = keyof typeof sky.hue;
export type SkyDay = keyof typeof sky.day;
export type MedalColor = keyof typeof sky.medal;
