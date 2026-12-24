import { pickCopy } from "@/lib/i18n";

import { whoMarksCopyBn } from "./copy.bn";

/** Every word of "Who marks attendance" (ADR-105): the page and its dialog. */
const whoMarksCopyEn = {
  title: "Who marks attendance",
  subtitle: "Which teachers can take each section's attendance. The office can always mark any section.",
  noAccess: "Only the office can change who marks attendance.",

  choice: "Your school's rule",
  rules: {
    section_teachers: { title: "The section's own teachers", body: "The class teacher and everyone who teaches a subject there." },
    timetable: { title: "From the timetable", body: "Whoever has the first period that day. It changes by itself with the timetable." },
    any_teacher: { title: "Any teacher", body: "Every teacher with a class in this branch can mark any section." },
    chosen: { title: "Teachers you pick", body: "You choose the teachers for each section." },
  },
  everyPeriodNote: "Your school marks every period, so from the timetable means everyone with a period in the section that day.",
  previewing: "You are looking at how this would be. Nothing has changed yet.",
  use: "Use this rule",
  back: "Keep the old one",
  saved: "Saved. Teachers see it right away.",

  each: "Each section",
  onDay: "Who marks on this day",
  anyone: "Any teacher",
  nobody: "Only the office",
  nobodyHint: "No teacher is on this section yet. Add one in Teaching.",
  fallback: {
    timetable: "No teacher in the timetable that day, so its own teachers mark it",
    chosen: "Nobody picked yet, so its own teachers mark it",
  },
  notJoined: "Hasn't joined the app yet",
  stuck: (n: number) => `In ${n === 1 ? "1 section" : `${n} sections`} nobody who marks that day has joined the app yet, so the office has to mark ${n === 1 ? "it" : "them"}.`,
  instead: "Someone else that day",
  pick: "Pick teachers",
  change: "Change",
  pickTitle: (section: string) => `Who marks ${section}?`,
  picked: (n: number) => (n === 1 ? "1 picked" : `${n} picked`),
  pickSave: "Save",
  pickSaved: (section: string) => `Saved for ${section}.`,

  requests: "Teachers asking",
  asks: (name: string, section: string) => `${name} wants to mark ${section}`,
  allow: "Allow",
  refuse: "Say no",
  allowed: (name: string) => `${name} can mark it now. They have been told.`,
  refused: (name: string) => `${name} has been told no.`,

  covers: "Someone else, for some days",
  coversEmpty: "When a teacher is away, name someone else for a day or a few days. It ends by itself.",
  give: "Name someone else",
  today: "Today",
  later: "Coming up",
  remove: "Take back",
  removeAsk: (name: string, section: string) => `Take ${section} back from ${name}?`,
  removeBody: "They can't mark it any more, and get a message. Marks already taken stay.",
  removed: "Taken back.",

  dialog: {
    title: "Someone else marks",
    titleFor: (section: string) => `Someone else marks ${section}`,
    body: "The usual teacher can still mark it too.",
    section: "Section",
    pickSection: "Pick a section",
    teacher: "Teacher",
    find: "Find a teacher",
    none: "No teacher by that name.",
    days: "For",
    today: "Today",
    tomorrow: "Tomorrow",
    dates: "Pick dates",
    from: "From",
    to: "To",
    confirm: "Give access",
    done: (name: string, section: string, days: string) => `${name} can mark ${section}, ${days}. They have been told.`,
    states: {
      ready: "",
      office: "Office: can already mark every section",
      no_login: "Hasn't joined the app yet",
      no_classes: "Has no classes yet",
    },
    already: "Already marks it",
  },
  days: (from: string, to: string) => `${from} to ${to}`,
} as const;

export type WhoMarksCopyEn = typeof whoMarksCopyEn;
export const whoMarksCopy = pickCopy(whoMarksCopyEn, whoMarksCopyBn);
