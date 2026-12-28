import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { Town } from "../../art/home";
import { useFormat } from "../../i18n/format";
import type { HomePage } from "../../lib/home";
import type { HomeworkItem } from "../../lib/homework";
import type { NoticeRow } from "../../lib/notices";
import { Enter } from "../../motion";
import { FAvatar, FMenu, FSegment, FSkyScreen, UNDER_CARD } from "../../ui";
import { useHomeworkWords } from "../homework/use-words";
import { Classes, Papers } from "./classes";
import { ChildHead, HomeHero, isNight, useHead } from "./head";
import type { HomeChild } from "./head";
import { GivenCard, NeedsCard, News } from "./list";
import { homeModel, newsFor } from "./model";
import type { HomeData } from "./model";
import { OverdueFees, Tiles } from "./tiles";
import type { TileGoal } from "./tiles";

/** Where the sky ends when no card stands under Bookie: just below the seat. */
const NO_CARD = -12;
const PROFILE = "profile";

/** The header, the same while Home loads. */
export function HomeTop({ child, siblings, onChild, onProfile, bell }: { child: HomeChild; siblings: readonly HomeChild[]; onChild: (studentId: string) => void; onProfile: () => void; bell?: ReactNode }) {
  const { t } = useTranslation("home");
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const several = siblings.length > 1;
  return (
    <>
      <ChildHead child={child} several={several} onPress={() => (several ? setOpen(true) : onProfile())} bell={bell} />
      {several ? (
        <FMenu
          testID="home-children"
          open={open}
          top={insets.top + 66}
          hue="blue"
          onClose={() => setOpen(false)}
          items={[
            ...siblings.map((s) => ({ key: s.studentId, label: s.firstName, note: s.className, selected: s.studentId === child.studentId, lead: <FAvatar name={s.name} photo={s.photo} size={40} /> })),
            { key: PROFILE, label: t("profile") },
          ]}
          onPick={(key) => {
            setOpen(false);
            if (key === PROFILE) onProfile();
            else onChild(key);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Family Home (`docs/design/mobile/prototype/student-home-v6.html`). It is
 * about one day at a time: today until school ends, then the next school day.
 * The top says the one thing that matters, the first cards what that day has
 * and needs, and the tiles below how things stand. The same for a student and
 * a parent, so the copy never says "you" or "your child".
 */
export function HomeView({
  data,
  child,
  siblings,
  bell,
  notice,
  board = null,
  prompt,
  startPage,
  onChild,
  onProfile,
  onHomework,
  onExam,
  onNotice,
  onTick,
  onGo,
  onRefresh,
  refreshing,
  bottomSpace,
}: {
  data: HomeData;
  child: HomeChild;
  siblings: readonly HomeChild[];
  bell?: ReactNode;
  /** A line under the header: no internet. */
  notice?: ReactNode;
  /** The newest notice from the school, while it is news. */
  board?: NoticeRow | null;
  /** Asks to turn on notifications, when it is time to. */
  prompt?: ReactNode;
  startPage?: HomePage;
  onChild: (studentId: string) => void;
  onProfile: () => void;
  onHomework: (item: HomeworkItem) => void;
  onExam: (examId: string) => void;
  onNotice: (noticeId: string) => void;
  onTick: (id: string) => void;
  onGo: (to: TileGoal) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  bottomSpace?: number;
}) {
  const { t } = useTranslation("home");
  const format = useFormat();
  const { now } = data;
  const model = useMemo(() => homeModel(data), [data]);
  const words = useHomeworkWords(now);

  // A pick holds for the day it was made; by itself Home follows the clock.
  const [picked, setPicked] = useState<{ day: string; page: HomePage } | null>(startPage ? { day: model.today, page: startPage } : null);
  const wanted = picked?.day === model.today ? picked.page : model.opens;
  const page = (model.pages.includes(wanted) ? wanted : model.opens) === "today" ? model.todayPage : model.aheadPage;
  const head = useHead(model, page, child, now);

  const teachers = data.timetable?.teachers ?? [];
  const news = useMemo(() => newsFor(data.items, page), [data.items, page]);
  const holidays = page.page === "ahead" && page.head.kind === "holidays";

  const cards: ReactNode[] = [];
  if (page.exam && !page.exam.single) {
    const { exam } = page;
    cards.push(<Papers key="papers" exam={exam} today={model.today} onOpen={() => onExam(exam.id)} />);
  }
  if (page.classes) cards.push(<Classes key="classes" page={page} teachers={teachers} items={data.items} today={model.today} now={now} words={words} onHomework={onHomework} />);
  if (page.needs && page.needs.total > 0) {
    cards.push(<NeedsCard key="needs" needs={page.needs} title={t(holidays ? "list.holiday" : "list.homework")} words={words} onOpen={onHomework} onTick={onTick} />);
  }
  if (page.page === "today" && !page.needs && page.given.length > 0) cards.push(<GivenCard key="given" items={page.given} words={words} onOpen={onHomework} />);

  const { daysAway, date } = model.aheadPage;
  return (
    <FSkyScreen
      testID="family-home"
      hue={head.hue}
      backdrop={<Town night={isNight(now)} sunk={cards.length > 0 ? 0 : UNDER_CARD - NO_CARD} />}
      under={cards.length > 0 ? undefined : NO_CARD}
      bottomSpace={bottomSpace}
      onRefresh={onRefresh}
      refreshing={refreshing}
      top={
        <>
          <HomeTop child={child} siblings={siblings} onChild={onChild} onProfile={onProfile} bell={bell} />
          {notice}
          {model.pages.length > 1 && model.aheadPage.head.kind !== "holidays" ? (
            <FSegment
              onSky
              testID="home-day"
              value={page.page}
              onChange={(next) => setPicked({ day: model.today, page: next })}
              options={[
                { key: "today", label: t("today") },
                { key: "ahead", label: daysAway === 1 ? t("tomorrow") : format.weekdayLong(date) },
              ]}
              style={styles.segment}
            />
          ) : null}
          <HomeHero key={`${page.page}-${head.word}`} head={head} onSeeResult={page.result ? () => onGo("exams") : undefined} />
        </>
      }
    >
      <Enter key={page.page} style={styles.cards}>
        {cards}
      </Enter>
      <OverdueFees fees={model.fees} onPress={() => onGo("fees")} />
      {prompt}
      <Tiles model={model} go={onGo} />
      <News items={news} notice={board} teachers={teachers} words={words} onOpen={onHomework} onNotice={onNotice} />
    </FSkyScreen>
  );
}

const styles = StyleSheet.create({
  segment: { marginTop: 14, marginHorizontal: 2 },
  cards: { gap: 12 },
});
