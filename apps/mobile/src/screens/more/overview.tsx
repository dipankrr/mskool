import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import type { Href } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { isEntryOpen, sortExams } from "../../lib/exams";
import { noticesCopy } from "../../lib/notices-copy";
import { printCopy } from "../../lib/print-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { gradient } from "../../theme/gradient";
import { radius, spacing } from "../../theme/tokens";
import { stageLabel } from "../exams/meta";
import { useExamList } from "../exams/use-exam-data";
import { docRows } from "../print/doc-rows";
import { useHomeData } from "../staff-home/use-home-data";
import { staffCounts } from "../staff/staff-list-logic";
import { teachingLine } from "../staff/teaching-logic";
import { openMoreArea } from "./open-area";
import { AREAS } from "./areas";
import type { AreaKey } from "./areas";
import { Head, Panel, Row, Shortcuts, caution, neutral } from "./parts";
import type { Hue, Shortcut } from "./parts";
import { currentTerm, daysUntil } from "./time";

const hueOf = (area: AreaKey): Hue => ({ fg: AREAS[area].h0, bg: AREAS[area].tint });

type Need = {
  key: string;
  area: AreaKey | null;
  icon: AppIconName;
  title: string;
  meta: string;
  action: string;
  go: () => void;
  warn?: boolean;
};

/**
 * Overview, the area More opens on: the school today in one hero, everything
 * that needs the caller from every area in one list, a tile per area that
 * opens its tab, and the things they most often start.
 *
 * Nothing here depends on a role's name. Each part asks only for the read
 * its permission hint allows (Home's reads, shared through the query cache),
 * and a part with nothing to say is left out.
 */
export function OverviewArea({
  areas,
  onOpen,
}: {
  areas: AreaKey[];
  onOpen: (area: AreaKey) => void;
}) {
  const { has } = usePermissions();
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const home = useHomeData({ allBranches: false });
  const exams = useExamList();

  const yearArgs = {
    organizationId: organizationId ?? "",
    schoolId: schoolId ?? "",
    academicYearId: academicYear?.id ?? "",
  };
  const terms = trpc.academic.term.list.useQuery(yearArgs, {
    enabled: Boolean(organizationId && academicYear) && has("academic_year:read"),
    staleTime: 300_000,
  });
  const classes = trpc.academic.class.list.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    { enabled: Boolean(organizationId) && has("class:read"), staleTime: 300_000 },
  );
  const ending = trpc.role.ending.useQuery(
    { organizationId: organizationId ?? "", forSchoolId: schoolId ?? "" },
    {
      enabled: Boolean(organizationId && schoolId) && has("role_assignment:read") && home.running,
      staleTime: 120_000,
    },
  );

  const term = currentTerm(terms.data ?? [], home.today);
  const sections = home.attendance.data?.sections ?? [];
  const staffNow = home.staff.data ? staffCounts(home.staff.data) : null;
  const awayToday = (home.staff.data ?? []).filter((person) => person.status === "on_leave").length;
  const examRows = sortExams(exams.data ?? []);
  const openExams = examRows.filter((row) => isEntryOpen(row.status));
  const ownLine = home.mine.data ? teachingLine(home.mine.data) : null;

  // Cheap to build from data already in hand, so no memo.
  const needs: Need[] = (() => {
    const list: Need[] = [];
    // The caller's own work first: papers to finish, their classes to mark.
    const papers = (home.papers.data?.open ?? []).filter((paper) => paper.entered < paper.students);
    if (papers.length > 0) {
      const next = papers[0]!;
      list.push({
        key: "papers",
        area: "exams",
        icon: "marks",
        title:
          papers.length === 1
            ? `Enter ${next.subjectName} marks`
            : `${papers.length} papers to finish`,
        meta: `${next.examName} · ${next.subjectName} ${next.className}-${next.sectionName}, ${next.entered} of ${next.students}`,
        action: "Enter",
        go: () => router.push({ pathname: "/exams/[examId]", params: { examId: next.examId } }),
      });
    }
    if (home.can.markAttendance && !home.attendance.data?.wholeSchool) {
      const unmarked = sections.filter((day) => day.marked === 0);
      if (unmarked.length > 0) {
        list.push({
          key: "attendance",
          area: null,
          icon: "attendance",
          title:
            unmarked.length === 1
              ? `Mark ${label(unmarked[0]!)}`
              : `${unmarked.length} classes to mark`,
          meta: `Today · ${unmarked.map(label).slice(0, 3).join(", ")}`,
          action: "Mark",
          go: () => router.navigate("/attendance"),
        });
      }
    } else if (home.attendance.data?.wholeSchool) {
      const unmarked = sections.filter((day) => day.marked === 0);
      if (unmarked.length > 0 && sections.length > 0) {
        list.push({
          key: "attendance",
          area: null,
          icon: "attendance",
          title: `${unmarked.length} of ${sections.length} classes not marked`,
          meta: `Today · ${unmarked.map(label).slice(0, 3).join(", ")}`,
          action: "View",
          go: () => router.navigate("/attendance"),
        });
      }
    }
    for (const exam of examRows) {
      if (exam.status === "under_verification" && has("marks:verify")) {
        list.push({
          key: `verify-${exam.id}`,
          area: "exams",
          icon: "checkCircle",
          title: `Verify ${exam.name}`,
          meta: `${exam.termName} · waiting for verification`,
          action: "Verify",
          go: () => router.push({ pathname: "/exams/[examId]", params: { examId: exam.id } }),
        });
      }
    }
    const waiting = home.notices.data;
    if (waiting && waiting.toApprove > 0) {
      list.push({
        key: "notices-approve",
        area: null,
        icon: "notice",
        title: noticesCopy.home.approve(waiting.toApprove),
        meta: noticesCopy.home.approveMeta,
        action: "Read",
        go: () => router.push("/notices?view=to_approve" as Href),
      });
    }
    if (waiting && waiting.needAnswer > 0) {
      list.push({
        key: "notices-answer",
        area: null,
        icon: "comments",
        title: noticesCopy.home.answer(waiting.needAnswer),
        meta: home.can.approveNotices ? noticesCopy.home.answerMetaAll : noticesCopy.home.answerMeta,
        action: "Answer",
        go: () => router.push("/notices?view=need_answer" as Href),
      });
    }
    const gaps = home.teaching.data
      ? home.teaching.data.totals.noClassTeacher + home.teaching.data.totals.noTeacher
      : 0;
    if (gaps > 0 && home.teaching.data) {
      const t = home.teaching.data.totals;
      list.push({
        key: "gaps",
        area: "staff",
        icon: "school",
        title: `${gaps} teaching ${gaps === 1 ? "gap" : "gaps"}`,
        meta: [
          t.noClassTeacher ? `${t.noClassTeacher} without a class teacher` : null,
          t.noTeacher ? `${t.noTeacher} subjects without a teacher` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        action: "Fill",
        go: () => router.push("/teaching"),
        warn: true,
      });
    }
    if (staffNow && staffNow.notOnApp.length > 0) {
      list.push({
        key: "joined",
        area: "staff",
        icon: "mail",
        title: `${staffNow.notOnApp.length} staff not on the app`,
        meta: staffNow.notOnApp
          .slice(0, 2)
          .map((p) => `${p.firstName} ${p.lastName}`.trim())
          .join(", "),
        action: "Invite",
        go: () => router.push("/staff-list"),
      });
    }
    const soon = (ending.data ?? []).filter((role) => {
      const days = daysUntil(role.expiresAt.slice(0, 10), home.today);
      return days >= 0 && days <= 7;
    });
    if (soon.length > 0) {
      const first = soon[0]!;
      const days = daysUntil(first.expiresAt.slice(0, 10), home.today);
      list.push({
        key: "ending",
        area: "staff",
        icon: "shield",
        title:
          soon.length === 1
            ? `A role ends ${days === 0 ? "today" : `in ${days} ${days === 1 ? "day" : "days"}`}`
            : `${soon.length} roles end this week`,
        meta: `${first.name} · ${first.scopeLabel}`,
        action: "Extend",
        go: () => router.push("/roles"),
      });
    }
    const attention = home.roster.data?.attention;
    if (attention && attention.noSection > 0) {
      list.push({
        key: "no-section",
        area: null,
        icon: "students",
        title: `${attention.noSection} students have no section`,
        meta: "Students · place them in a class",
        action: "Place",
        go: () => router.navigate("/(staff)/(tabs)/students"),
      });
    }
    if (attention && attention.noPhoto > 0 && has("student:update")) {
      list.push({
        key: "no-photo",
        area: null,
        icon: "camera",
        title: `${attention.noPhoto} students without a photo`,
        meta: "Students · bulk upload or photo day",
        action: "Add",
        go: () => router.push("/students/photos"),
      });
    }
    return list;
  })();

  const tiles = areas
    .filter((area) => area !== "overview")
    .map((area) => ({ area, line: tileLine(area) }));

  function tileLine(area: AreaKey): string {
    switch (area) {
      case "exams":
        return openExams[0]
          ? `${openExams[0].name} · ${stageLabel(openExams[0].status)}`
          : exams.data
            ? `${exams.data.length} this session`
            : "Marks and results";
      case "academics":
        return classes.data
          ? `${classes.data.length} classes${term ? ` · ${term.name}` : ""}`
          : "Classes and subjects";
      case "staff":
        return staffNow
          ? `${staffNow.all} on roll${awayToday ? ` · ${awayToday} away` : ""}`
          : "People and roles";
      case "teaching":
        return ownLine ?? "Your classes";
      case "payroll":
        return "Salaries and payments";
      case "school":
        return academicYear ? `${academicYear.name} running` : "Branches and sessions";
      default:
        return "";
    }
  }

  const shortcuts = useShortcuts();

  // Students, staff and classes as three doors with their counts; one the
  // caller may not read is left out.
  const counts: {
    key: string;
    label: string;
    value: number;
    icon: AppIconName;
    hue: Hue;
    go: () => void;
  }[] = [];
  if (home.roster.data) {
    counts.push({
      key: "students",
      label: "Students",
      value: home.roster.data.counts.current,
      icon: "students",
      hue: hueOf("overview"),
      go: () => router.navigate("/(staff)/(tabs)/students"),
    });
  }
  if (staffNow) {
    counts.push({
      key: "staff",
      label: "Staff",
      value: staffNow.all,
      icon: "personAdd",
      hue: hueOf("staff"),
      go: () => (areas.includes("staff") ? onOpen("staff") : router.push("/staff-list")),
    });
  }
  if (classes.data) {
    counts.push({
      key: "classes",
      label: "Classes",
      value: classes.data.length,
      icon: "stack",
      hue: hueOf("academics"),
      go: () => (areas.includes("academics") ? onOpen("academics") : router.push("/class-section")),
    });
  }

  // Print's documents, the same list and permissions as Print's own menu.
  const docs = docRows({
    has,
    closeSheet: () => undefined,
    onSwitch: (doc) => router.push({ pathname: "/print", params: { doc } }),
  }).filter((doc) => doc.key !== "admit" || has("exam:read"));

  return (
    <View>
      {counts.length > 0 ? (
        <View style={styles.counts} testID="more-overview-counts">
          {counts.map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={`${item.value} ${item.label}`}
              onPress={item.go}
              style={({ pressed }) => [styles.count, pressed ? styles.pressed : null]}
              testID={`more-count-${item.key}`}
            >
              <View style={[styles.countIcon, { backgroundColor: item.hue.bg }]}>
                <AppIcon name={item.icon} size={17} color={item.hue.fg} />
              </View>
              <ThemedText variant="numeric" numberOfLines={1} style={styles.countValue}>
                {item.value}
              </ThemedText>
              <View style={styles.countName}>
                <ThemedText variant="meta" numberOfLines={1}>
                  {item.label}
                </ThemedText>
                <AppIcon name="chevronRight" size={13} color={colors.muted} />
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      {needs.length > 0 ? (
        <>
          <Head title="Needs you" count={needs.length} />
          <Panel testID="more-overview-needs">
            {needs.slice(0, 6).map((need, index) => {
              const hue = need.warn ? caution : need.area ? hueOf(need.area) : neutral;
              return (
                <Row
                  key={need.key}
                  first={index === 0}
                  icon={need.icon}
                  hue={hue}
                  title={need.title}
                  meta={need.meta}
                  action={{ label: need.action, onPress: need.go }}
                  testID={`more-need-${need.key}`}
                />
              );
            })}
          </Panel>
        </>
      ) : null}

      {has("announcement:read") ? (
        <>
          <Head title={noticesCopy.title} />
          <Panel>
            <Row
              first
              icon="notice"
              hue={neutral}
              title={noticesCopy.home.open}
              meta={has("announcement:create") ? noticesCopy.home.more : noticesCopy.home.moreRead}
              onPress={() => router.push("/notices" as Href)}
              testID="more-notices"
            />
          </Panel>
        </>
      ) : null}

      {docs.length > 0 ? (
        <>
          <Head title={printCopy.title} />
          <View style={styles.printCard} testID="more-overview-print-card">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Print. Slips, cards, report cards and fee papers"
              onPress={docs[0]!.onPress}
              style={({ pressed }) => [styles.print, pressed ? styles.pressedRow : null]}
              testID="more-overview-print"
            >
              <View style={styles.printIcon}>
                <AppIcon name="print" size={22} color={colors.onAccent} />
              </View>
              <View style={styles.grow}>
                <ThemedText variant="name">Print anything</ThemedText>
                <ThemedText variant="meta" numberOfLines={2}>
                  Slips, admit and ID cards, report cards, fee papers
                </ThemedText>
              </View>
            </Pressable>
            <View style={styles.docs}>
              {docs.map((doc, index) => (
                <Pressable
                  key={doc.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${doc.label}. ${doc.meta}`}
                  onPress={doc.onPress}
                  style={({ pressed }) => [
                    styles.doc,
                    docs.length % 2 === 1 && index === docs.length - 1 ? styles.tileWide : null,
                    pressed ? styles.pressed : null,
                  ]}
                  testID={`more-print-${doc.key}`}
                >
                  <View style={[styles.docIcon, { backgroundColor: doc.hue.bg }]}>
                    <AppIcon name={doc.icon} size={17} color={doc.hue.fg} />
                  </View>
                  <ThemedText
                    variant="caption"
                    numberOfLines={2}
                    style={styles.grow}
                    maxFontSizeMultiplier={1.3}
                  >
                    {doc.label}
                  </ThemedText>
                </Pressable>
              ))}
            </View>
          </View>
        </>
      ) : null}

      {tiles.length > 0 ? (
        <>
          <Head title="Areas" />
          <View style={styles.tiles}>
            {tiles.map(({ area, line }) => {
              const look = AREAS[area];
              return (
                <Pressable
                  key={area}
                  accessibilityRole="button"
                  accessibilityLabel={`${look.label}. ${line}`}
                  onPress={() => onOpen(area)}
                  style={({ pressed }) => [
                    styles.tile,
                    tiles.length % 2 === 1 && area === tiles[tiles.length - 1]!.area
                      ? styles.tileWide
                      : null,
                    {
                      ...gradient(`linear-gradient(160deg, #FFFFFF 35%, ${look.band})`),
                    },
                    pressed ? styles.pressed : null,
                  ]}
                  testID={`more-tile-${area}`}
                >
                  <View
                    style={[
                      styles.tileIcon,
                      {
                        ...gradient(`linear-gradient(150deg, ${look.h1}, ${look.h0})`),
                      },
                    ]}
                  >
                    <AppIcon name={look.icon} size={19} color={colors.onAccent} />
                  </View>
                  <View style={styles.tileName}>
                    <ThemedText variant="name">{look.label}</ThemedText>
                    <AppIcon name="chevronRight" size={14} color={look.h0} />
                  </View>
                  <ThemedText variant="meta" numberOfLines={2}>
                    {line}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      {shortcuts.length > 0 ? (
        <>
          <Head title="Start something" />
          <Shortcuts items={shortcuts} />
        </>
      ) : null}
    </View>
  );
}

function label(day: { className: string; sectionName: string }): string {
  const cls = day.className.replace(/^class\s+/i, "").trim();
  return day.sectionName.toLowerCase().startsWith(cls.toLowerCase())
    ? day.sectionName
    : `${cls}-${day.sectionName}`;
}

/** The four things this caller most often starts, by what they may do. */
function useShortcuts(): Shortcut[] {
  const { has } = usePermissions();
  const all: (Shortcut & { can: boolean })[] = [
    {
      key: "create-exam",
      label: "Create an exam",
      icon: "exams",
      hue: hueOf("exams"),
      add: true,
      can: has("exam:create"),
      onPress: () => router.push("/exams/exam-form"),
    },
    {
      key: "add-staff",
      label: "Add staff",
      icon: "personAdd",
      hue: hueOf("staff"),
      add: true,
      can: has("staff:create"),
      onPress: () => router.push("/staff-form"),
    },
    {
      key: "admit",
      label: "Admit a student",
      icon: "students",
      hue: hueOf("overview"),
      add: true,
      can: has("student:create"),
      onPress: () => router.push("/admit-student"),
    },
    {
      key: "add-class",
      label: "Add a class",
      icon: "stack",
      hue: hueOf("academics"),
      add: true,
      can: has("class:create"),
      onPress: () => router.push({ pathname: "/class-section", params: { create: "1" } } as Href),
    },
    {
      key: "assign",
      label: "Assign a teacher",
      icon: "school",
      hue: hueOf("staff"),
      add: true,
      can: has("teacher_assignment:create"),
      onPress: () => router.push("/teaching"),
    },
    {
      key: "marks",
      label: "Enter marks",
      icon: "marks",
      hue: hueOf("exams"),
      add: true,
      can: has("marks:create"),
      onPress: () => openMoreArea("exams"),
    },
    {
      key: "homework",
      label: "Give homework",
      icon: "homework",
      hue: hueOf("academics"),
      add: true,
      can: has("homework:create"),
      onPress: () => router.push("/homework/give"),
    },
    {
      key: "mark",
      label: "Mark attendance",
      icon: "attendance",
      hue: hueOf("overview"),
      add: true,
      can: has("attendance:create"),
      onPress: () => router.navigate("/attendance"),
    },
  ];
  return all.filter((item) => item.can).slice(0, 4);
}

const CARD_SHADOW = "0 1px 2px rgba(16, 24, 40, 0.04), 0 6px 18px rgba(16, 24, 40, 0.06)";

const styles = StyleSheet.create({
  grow: {
    flex: 1,
    minWidth: 0,
  },
  counts: {
    flexDirection: "row",
    gap: spacing.md - 2,
  },
  count: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radius.xl - 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    boxShadow: CARD_SHADOW,
  },
  countIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  countValue: {
    marginTop: spacing.md,
  },
  countName: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  printCard: {
    borderRadius: radius.xl - 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    boxShadow: CARD_SHADOW,
    overflow: "hidden",
  },
  print: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg - 2,
  },
  pressedRow: {
    backgroundColor: "rgba(16, 24, 40, 0.04)",
  },
  printIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    ...gradient("linear-gradient(150deg, #3A4A66, #101828)"),
  },
  docs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  doc: {
    width: "48.6%",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: "#F5F6F8",
  },
  docIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  tiles: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md - 2,
  },
  tile: {
    width: "48.4%",
    minHeight: 124,
    padding: spacing.lg - 2,
    borderRadius: radius.xl - 2,
    gap: spacing.xxs,
    boxShadow: "0 1px 2px rgba(16, 24, 40, 0.04), 0 6px 18px rgba(16, 24, 40, 0.06)",
  },
  tileWide: {
    width: "100%",
  },
  tileIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: "auto",
  },
  tileName: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginTop: spacing.md,
  },
  pressed: {
    opacity: 0.85,
  },
});
