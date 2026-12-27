import type { ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Glyph } from "../../art";
import { BookieScene, ClassCard, Envelope, SCENE, SchoolBag } from "../../art/home";
import { DuePage } from "../../art/fees";
import { useFormat } from "../../i18n/format";
import { clockAt, isDone } from "../../lib/home";
import type { Needs } from "../../lib/home";
import { Pop } from "../../motion";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FAvatar, FSkyButton, FSkyNote, FSkyWord, FTap, FText } from "../../ui";
import type { AheadPage, HomeModel, TodayPage } from "./model";

export type HomeChild = { studentId: string; name: string; firstName: string; photo: string | null; className: string; badge: string };

/** Who this is, large and with their photo; the bell at the end. */
export function ChildHead({ child, several, onPress, bell }: { child: HomeChild; several: boolean; onPress: () => void; bell?: ReactNode }) {
  const { t } = useTranslation("home");
  const { sky } = useFamilyTheme();
  return (
    <View style={styles.head}>
      <FTap testID="home-child" label={t(several ? "chooseChild" : "openProfile", { name: child.firstName, class: child.className })} onPress={onPress} style={styles.child}>
        <FAvatar name={child.name} photo={child.photo} size={48} ring={sky.white} />
        <View style={styles.shrink}>
          <View style={styles.name}>
            <FText variant="skyCount" tint={sky.white} numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.shrink}>
              {child.firstName}
            </FText>
            {several ? <Glyph name="down" size={18} color={sky.white} /> : null}
          </View>
          <FText variant="skyNoteStrong" tint={sky.onSkySoft} numberOfLines={1} maxFontSizeMultiplier={1.15}>
            {child.className}
          </FText>
        </View>
      </FTap>
      {bell}
    </View>
  );
}

/** After dark the moon is up and the lamps are lit. */
export const isNight = (now: Date) => now.getHours() >= 17 || now.getHours() < 5;

type Head = { hue: SkyHue; word: string; title?: boolean; note: string | null; art: ReactNode; solo?: boolean };

/** Which subjects look out of the bag: what is ready, things to carry first. */
const packed = (needs: Needs) => [...new Set([...needs.bring, ...needs.work].filter(isDone).map((i) => i.subjectName))];

/** The one thing the top says, in words and as a picture. */
export function useHead(model: HomeModel, page: TodayPage | AheadPage, child: HomeChild, now: Date): Head {
  const { t } = useTranslation("home");
  const format = useFormat();
  const night = isNight(now);
  const time = (minutes: number) => format.time(clockAt(minutes));
  const calendar = (iso: string, mark?: "good" | "missed") => <DuePage width={68} month={format.month(iso, "short").toUpperCase()} day={format.day(iso)} mark={mark} />;
  const timetabled = [...new Set((page.classes?.rows ?? []).flatMap((r) => (r.kind === "lesson" && r.isSubject ? [r.name] : [])))];

  if (page.result) {
    return { hue: "blue", word: t("head.result"), note: page.result.label, art: <BookieScene night={night} up><Envelope /></BookieScene> };
  }
  const paper = page.exam?.papers[0];
  if (page.head.kind === "exam" && page.exam && paper) {
    const at = format.time(paper.startTime);
    const day = page.page === "ahead" && page.daysAway !== 1 ? format.weekdayLong(page.date) : null;
    const what = t(day ? "note.paperDay" : "note.paper", { subject: paper.subjectName, day, time: at });
    return {
      hue: "violet",
      word: t(page.exam.single ? "head.test" : "head.exam"),
      note: paper.venue ? t("note.venue", { paper: what, venue: paper.venue }) : what,
      art: <BookieScene night={night} up={page.page === "today"}>{calendar(page.date)}</BookieScene>,
    };
  }

  if (page.page === "ahead") {
    if (model.startsOn) {
      return { hue: "blue", word: t("head.newSession"), note: t("note.sessionStarts", { date: format.fullDay(model.startsOn) }), art: <BookieScene night={night} up><ClassCard text={child.badge} /></BookieScene> };
    }
    const { head, needs, classes } = page;
    if (head.kind === "holidays") {
      return { hue: "blue", word: t("head.holidays"), note: page.daysAway === null ? t("note.closed") : t("note.opens", { date: format.fullDay(page.date) }), art: <BookieScene night={false} up shades /> };
    }
    const half = page.kind === "half_day";
    const day = format.weekdayLong(page.date);
    const note =
      page.daysAway === 1
        ? classes
          ? t(half ? "note.halfDayAt" : "note.schoolAt", { time: time(classes.starts) })
          : t(half ? "note.halfDay" : "note.forTomorrow")
        : classes
          ? t("note.forDayAt", { day, time: time(classes.starts) })
          : t("note.forDay", { day });
    const done = needs.total - needs.left;
    if (head.kind === "todo") return { hue: "blue", word: t("head.todo", { count: head.count }), note, art: <BookieScene night={night} hop={done}><SchoolBag subjects={packed(needs)} /></BookieScene> };
    const ready = head.kind === "ready";
    return {
      hue: "green",
      word: t(ready ? "head.ready" : "head.free"),
      note,
      art: <BookieScene night={night} up confetti={ready} hop={done}><SchoolBag full subjects={ready ? packed(needs) : timetabled} /></BookieScene>,
    };
  }

  const { head } = page;
  // The date itself is on the calendar page.
  const today = format.weekdayLong(page.date);
  switch (head.kind) {
    case "absent":
      return { hue: "red", word: t("head.absent"), note: today, solo: true, art: <DuePage width={112} month={format.month(page.date, "short").toUpperCase()} day={format.day(page.date)} mark="missed" /> };
    case "leave":
      return { hue: "blue", word: t("head.leave"), note: today, art: <BookieScene night={night}>{calendar(page.date)}</BookieScene> };
    case "starts": {
      const first = timetabled[0];
      const needs = page.needs;
      return {
        hue: "blue",
        word: time(head.at),
        note: page.kind === "half_day" ? t("note.halfDay") : first ? t("note.startsFirst", { subject: first }) : t("note.starts"),
        art: (
          <BookieScene night={night} up={needs?.left === 0} hop={needs ? needs.total - needs.left : 0}>
            <SchoolBag full={needs?.left === 0} subjects={needs && needs.total > 0 ? packed(needs) : timetabled} />
          </BookieScene>
        ),
      };
    }
    case "inSchool": {
      const note = { not_marked: "notMarked", present: "markedPresent", late: "markedLate", half_day: "markedHalfDay" } as const;
      return {
        hue: "blue",
        word: t("head.inSchool"),
        note: t(`note.${note[head.status as keyof typeof note] ?? "notMarked"}`),
        art: <BookieScene night={night} up={head.status !== "not_marked"}><SchoolBag subjects={timetabled} /></BookieScene>,
      };
    }
    case "came":
      return { hue: "green", word: t(`head.${head.status}`), note: today, art: <BookieScene night={night} up>{calendar(page.date, "good")}</BookieScene> };
    default:
      return {
        hue: "blue",
        word: head.kind === "over" ? t("head.over") : format.weekdayLong(page.date),
        note: head.kind === "over" ? t("note.notMarked") : format.date(page.date),
        art: <BookieScene night={night}><SchoolBag subjects={timetabled} /></BookieScene>,
      };
  }
}

/** The words, with Bookie sitting on the edge of the card below them. */
export function HomeHero({ head, onSeeResult }: { head: Head; onSeeResult?: () => void }) {
  const { t } = useTranslation("home");
  const { width } = useWindowDimensions();
  // The words keep about 165 points; on a narrow phone the picture gives way.
  const scale = Math.min(1, Math.max(0.78, (width - 40 - 165) / (SCENE.width - 6)));
  return (
    <>
      <View style={styles.hero} testID="home-hero">
        <View style={{ width: head.solo ? "62%" : width - 34 - SCENE.width * scale }}>
          <FSkyWord testID="home-word">{head.word}</FSkyWord>
          {head.note ? <FSkyNote>{head.note}</FSkyNote> : null}
        </View>
        {head.solo ? (
          <View pointerEvents="none" style={styles.solo}>
            <Pop>{head.art}</Pop>
          </View>
        ) : (
          <View pointerEvents="none" style={[styles.scene, { transform: [{ scale }] }]}>
            {head.art}
          </View>
        )}
      </View>
      {onSeeResult ? <FSkyButton testID="home-see-result" look="onSky" label={t("seeResult")} onPress={onSeeResult} style={styles.button} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingLeft: 6, paddingRight: 2, marginTop: 2 },
  child: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11 },
  name: { flexDirection: "row", alignItems: "center", gap: 4 },
  hero: { minHeight: 146, paddingTop: 24, paddingLeft: 8, paddingBottom: 24 },
  scene: { position: "absolute", right: -6, bottom: -SCENE.overhang, transformOrigin: "right bottom" },
  solo: { position: "absolute", right: 8, bottom: 16 },
  button: { marginHorizontal: 2, marginBottom: 18 },
});
