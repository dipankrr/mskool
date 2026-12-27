import { useTranslation } from "react-i18next";

import { useFormat } from "../../i18n/format";
import { addDays, clockOf, isoOf } from "../../lib/days";
import { dayMark, needsWork, resultLabel } from "../../lib/homework";
import type { HomeworkItem, PortalItem } from "../../lib/homework";
import { useFamilyTheme } from "../../theme";

export type PillLook = keyof ReturnType<typeof useFamilyTheme>["sky"]["homework"]["pill"];

/** The words Homework says about days, times and results, the same on every one of its screens. */
export function useHomeworkWords(now: Date) {
  const { t } = useTranslation("homework");
  const format = useFormat();
  const today = isoOf(now);

  /** "Today", "Tomorrow", "Sat, 19 Dec". */
  const day = (iso: string): string =>
    iso === today
      ? t("day.today")
      : iso === addDays(today, 1)
        ? t("day.tomorrow")
        : iso === addDays(today, -1)
          ? t("day.yesterday")
          : format.date(iso, "weekdayDayMonth");

  const time = (value: Date | string) => format.time(clockOf(new Date(value)));

  /** "Tomorrow, 8:00 AM". */
  const when = (value: Date | string): string => t("when", { day: day(isoOf(new Date(value))), time: time(value) });

  /** The time alone when it is today: "8:00 PM", "Sat, 19 Dec". */
  const until = (value: Date | string): string => {
    const iso = isoOf(new Date(value));
    return iso === today ? time(value) : format.date(iso, "weekdayDayMonth");
  };

  /** The result in short: "9/10", "A", "Good"; the check itself when there is no mark. */
  const result = (item: PortalItem): string => {
    const r = resultLabel(item);
    if (!r) return t(`detail.checkLook.${item.checkStatus ?? "done"}`);
    return "remark" in r ? t(`remark.${r.remark}`) : r.value + (r.unit ?? "");
  };

  /** The word at the end of a row, and its colour. */
  const pill = (item: HomeworkItem): { text: string; look: PillLook } => {
    if (item.ready) return { text: item.comesBack === "brought" ? t("pill.ready") : t("word.done"), look: "good" };
    switch (item.word) {
      case "to_do":
        return dayMark(item, now) === "care" ? { text: t("pill.late"), look: "care" } : { text: t("word.to_do"), look: "todo" };
      case "redo":
        return { text: t("word.redo"), look: "care" };
      case "missed":
        return { text: t("word.missed"), look: "missed" };
      case "checked":
        return { text: result(item), look: needsWork(item) ? "care" : item.checkStatus === "absent" ? "quiet" : "good" };
      case "sent":
        return item.comesBack === "tick" ? { text: t("word.done"), look: "good" } : { text: t("word.sent"), look: "quiet" };
      default:
        return { text: t(`word.${item.word}`), look: "quiet" };
    }
  };

  /** A row's quiet line: its subject, and how long or who. */
  const about = (item: HomeworkItem): string => {
    const subject = item.kind === "quiz" || item.kind === "project" ? t(`row.${item.kind}`, { subject: item.subjectName }) : item.subjectName;
    const mark = dayMark(item, now);
    const late = item.word === "to_do" && mark === "care";
    const detail = late
      ? t("row.by", { when: until(item.closeAt) })
      : mark === "open" && item.estimatedMinutes
        ? format.duration(item.estimatedMinutes)
        : item.teacherName;
    return t("row.with", { subject, detail });
  };

  return { day, time, when, until, result, pill, about };
}
