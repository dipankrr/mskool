import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Glyph } from "../../art";
import { PinnedPaper } from "../../art/notices";
import { SubjectIcon } from "../../art/subjects";
import { isDone } from "../../lib/home";
import type { Needs, Timetable } from "../../lib/home";
import { needsWork } from "../../lib/homework";
import type { HomeworkItem } from "../../lib/homework";
import type { NoticeRow } from "../../lib/notices";
import { useFamilyTheme } from "../../theme";
import { FAvatar, FBox, FBoxLabel, FTap, FText } from "../../ui";
import { HomeworkRow } from "../homework/list-view";
import type { useHomeworkWords } from "../homework/use-words";

type Words = ReturnType<typeof useHomeworkWords>;

function Head({ title, note, under = false }: { title: string; note?: string | null; under?: boolean }) {
  const { sky } = useFamilyTheme();
  return (
    <View style={[styles.head, under ? [styles.under, { borderColor: sky.line }] : null]}>
      <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header" numberOfLines={1} style={styles.grow}>
        {title}
      </FText>
      {note ? (
        <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
          {note}
        </FText>
      ) : null}
    </View>
  );
}

/**
 * What a day needs: the homework still open, then the things to carry, which
 * are ticked right here because the app has nothing to send for them.
 */
export function NeedsCard({ needs, title, words, onOpen, onTick }: { needs: Needs; title: string; words: Words; onOpen: (item: HomeworkItem) => void; onTick: (id: string) => void }) {
  const { t } = useTranslation("home");
  const { work, bring } = needs;
  if (work.length + bring.length === 0) return null;
  const open = work.filter((i) => !isDone(i));
  const done = work.length - open.length;
  return (
    <FBox testID="home-needs" style={styles.card}>
      {work.length > 0 ? (
        <>
          <Head title={title} note={done > 0 ? t("list.count", { done, total: work.length }) : null} />
          <View style={styles.rows}>
            {(open.length > 0 ? open : work).map((item, i) => (
              <HomeworkRow key={item.studentAssignmentId} item={item} first={i === 0} words={words} onPress={() => onOpen(item)} />
            ))}
          </View>
        </>
      ) : null}
      {bring.length > 0 ? (
        <>
          <Head title={t("list.bring")} under={work.length > 0} />
          <View style={styles.grid}>
            {bring.map((item) => (
              <Bring key={item.studentAssignmentId} item={item} onOpen={() => onOpen(item)} onTick={() => onTick(item.studentAssignmentId)} />
            ))}
          </View>
        </>
      ) : null}
    </FBox>
  );
}

/** One thing to bring. A tap ticks it; once the teacher has it, a tap opens it. */
function Bring({ item, onOpen, onTick }: { item: HomeworkItem; onOpen: () => void; onTick: () => void }) {
  const { t } = useTranslation("home");
  const { sky } = useFamilyTheme();
  const k = sky.home.bring;
  const on = isDone(item);
  const mine = item.word === "to_do";
  return (
    <FTap
      testID={`home-bring-${item.studentAssignmentId}`}
      role={mine ? "checkbox" : "button"}
      state={mine ? { checked: on } : undefined}
      label={t("list.bringA11y", { title: item.title, subject: item.subjectName })}
      onPress={mine ? onTick : onOpen}
      style={[styles.thing, { borderRadius: k.radius, backgroundColor: on ? k.onBg : k.bg }]}
    >
      <SubjectIcon name={item.subjectName} size={52} />
      <FText variant="skyNoteStrong" tint={sky.ink} align="center" numberOfLines={2} maxFontSizeMultiplier={1.2} style={styles.thingName}>
        {item.title}
      </FText>
      <FText variant="skySmall" tint={sky.soft} align="center" numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {item.subjectName}
      </FText>
      <View style={[styles.box, { borderRadius: k.boxRadius }, on ? { backgroundColor: sky.home.tick } : { backgroundColor: sky.white, borderWidth: 2, borderColor: k.box }]}>
        {on ? <Glyph name="tick" size={15} weight={3.4} color={sky.white} /> : null}
      </View>
    </FTap>
  );
}

/** Homework the teachers gave today. */
export function GivenCard({ items, words, onOpen }: { items: readonly HomeworkItem[]; words: Words; onOpen: (item: HomeworkItem) => void }) {
  const { t } = useTranslation("home");
  if (items.length === 0) return null;
  return (
    <FBox testID="home-given" style={styles.card}>
      <Head title={t("list.given")} />
      <View style={styles.rows}>
        {items.map((item, i) => (
          <HomeworkRow key={item.studentAssignmentId} item={item} first={i === 0} words={words} onPress={() => onOpen(item)} />
        ))}
      </View>
    </FBox>
  );
}

const MOST = 4;

/** A notice from the board, and what teachers checked, sent back or wrote since the homework was last opened. */
export function News({ items, notice, teachers, words, onOpen, onNotice }: { items: readonly HomeworkItem[]; /** The newest from the board, while it is news. */ notice: NoticeRow | null; teachers: Timetable["teachers"]; words: Words; onOpen: (item: HomeworkItem) => void; onNotice: (id: string) => void }) {
  const { t } = useTranslation("home");
  const { t: tn } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  if (items.length === 0 && !notice) return null;
  const photo = (name: string) => {
    const p = teachers.find((x) => x.name === name)?.photo;
    return p?.thumbUrl ?? p?.url ?? null;
  };
  return (
    <>
      <FBoxLabel title={t("news.title")} />
      <FBox testID="home-news" style={styles.news}>
        {notice ? (
          <FTap testID="home-notice" onPress={() => onNotice(notice.id)} scaleTo={0.985} style={styles.row}>
            <PinnedPaper tag={notice.tag} />
            <View style={styles.grow}>
              <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={2}>
                {notice.title}
              </FText>
              <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
                {t("news.notice", { tag: tn(`tag.${notice.tag}`) })}
              </FText>
            </View>
          </FTap>
        ) : null}
        {items.slice(0, MOST).map((item, i) => {
          const replied = item.newReplies > 0;
          const kind = replied ? "replied" : item.word === "redo" ? "sentBack" : item.word === "checked" ? "checked" : "gave";
          const detail = kind === "checked" || needsWork(item) ? words.result(item) : kind === "sentBack" ? null : item.title;
          return (
            <FTap key={item.studentAssignmentId} testID={`home-news-${i}`} onPress={() => onOpen(item)} scaleTo={0.985} style={styles.row}>
              {i > 0 || notice ? <View style={[styles.rule, { backgroundColor: sky.line }]} /> : null}
              <FAvatar name={item.teacherName} photo={photo(item.teacherName)} size={42} />
              <View style={styles.grow}>
                <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={2}>
                  {t(`news.${kind}`, { teacher: item.teacherName, title: item.title })}
                </FText>
                <FText variant="skyNote" tint={sky.soft} numberOfLines={2}>
                  {detail ? t("news.with", { subject: item.subjectName, detail }) : item.subjectName}
                </FText>
              </View>
            </FTap>
          );
        })}
      </FBox>
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  card: { paddingBottom: 6 },
  head: { flexDirection: "row", alignItems: "baseline", gap: 12, paddingTop: 16, paddingBottom: 2, marginLeft: 20, marginRight: 18 },
  under: { borderTopWidth: 1, marginTop: 4, paddingTop: 14 },
  rows: { paddingBottom: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10 },
  thing: { flexGrow: 1, flexBasis: "30%", maxWidth: "48%", alignItems: "center", paddingTop: 14, paddingBottom: 12, paddingHorizontal: 8, borderCurve: "continuous" },
  thingName: { marginTop: 7 },
  box: { position: "absolute", right: 8, top: 8, width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  news: { paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 70, paddingHorizontal: 16, paddingVertical: 10 },
  rule: { position: "absolute", left: 72, right: 16, top: 0, height: 1 },
});
