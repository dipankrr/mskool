import { colors } from "../../theme/brand-admin";

/** One hue: its tint and ink for a lesson, and the strong colour of the lesson that is on now. */
export type LessonTone = { bg: string; fg: string; strong: string };

/** The web desk's subject colours, in its order, so Maths is the same blue on both. */
const TONES: readonly LessonTone[] = [
  { bg: "#E2ECFC", fg: "#1B4F9C", strong: "#1D63C7" },
  { bg: "#ECE6FB", fg: "#5B3AA8", strong: "#6941C6" },
  { bg: "#DAF2E9", fg: "#0C5F4E", strong: "#0A7D66" },
  { bg: "#FDEADB", fg: "#8F3E06", strong: "#C94F08" },
  { bg: "#FAF0CB", fg: "#6F4E00", strong: "#8A6500" },
  { bg: "#DBF0F7", fg: "#0B586F", strong: "#0E7490" },
  { bg: "#FBE4EB", fg: "#95284F", strong: "#C2336A" },
  { bg: "#E8F2D1", fg: "#445D0E", strong: "#4F7A12" },
  { bg: "#F7E2F6", fg: "#802C84", strong: "#A0369F" },
  { bg: "#E7EBF1", fg: "#3E4E67", strong: "#475A78" },
  { bg: "#E0E7FF", fg: "#3730A3", strong: "#4F46E5" },
  { bg: "#FFE4DC", fg: "#9A3412", strong: "#C2410C" },
];
/** A teacher's classes, starting where neighbours differ most. */
const CLASS_ORDER = [5, 7, 4, 8, 2, 3, 1, 9, 0, 6, 10, 11];

/** A lesson with no subject, such as Assembly. */
export const LABEL_TONE: LessonTone = { bg: "#EDEFF3", fg: "#475467", strong: "#475467" };
export const RED = colors.tone.critical.fg;
export const RED_TINT = "#FDE7E4";
export const INDIGO = colors.area.calendar.fg;
export const INDIGO_TINT = colors.area.calendar.bg;
export const BLUE = colors.area.fees.fg;
export const BLUE_TINT = colors.area.fees.bg;
export const LINE = "rgba(16, 24, 40, 0.1)";
export const PRESSED = { transform: [{ scale: 0.975 }] };

export const subjectTones = (subjectIds: readonly string[]) => new Map([...new Set(subjectIds)].map((id, i) => [id, TONES[i % TONES.length]!]));
export const classTones = (ownerIds: readonly string[]) => new Map([...new Set(ownerIds)].map((id, i) => [id, TONES[CLASS_ORDER[i % TONES.length]!]!]));
