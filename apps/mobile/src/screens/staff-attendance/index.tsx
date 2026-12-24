import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { useTabBarSpace } from "../../components/tab-bar";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext, useBranchMeta } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { errorMessage } from "../../lib/errors";
import { todayIso } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { gutter, radius, spacing } from "../../theme/tokens";
import { clampIsoDate } from "./calendar-month";
import { SetupPrompt } from "./manage/calendar-panel";
import { MarkingPanel } from "./marking-panel";
import { SectionSheet } from "./section-sheet";
import { SummaryPanel } from "./summary-panel";
import { firstSection } from "./marker-words";
import { RequestSheet } from "./request-sheet";
import { useMarkerSections, useMarkersChanged } from "./use-marker-sections";
import type { MarkerSectionRow } from "./use-marker-sections";
import { ViewToggle } from "./view-toggle";
import type { AttendanceView } from "./view-toggle";

/**
 * Staff attendance — the tab shell (chunk 2). The shell owns what both panels
 * share: which section (route params first — a home card names one — else the
 * first visible), the section switcher, and the Mark ⇄ Summary toggle.
 *
 * Both panels stay mounted; the inactive one is hidden with `display: none`
 * plus accessibility hiding, so an unsaved marking draft survives a glance at
 * the summary. A section change remounts both (the `key`), the chunk-1 rule
 * that a draft belongs to one section's day.
 */
export function AttendanceScreen() {
  const { has, hasAny } = usePermissions();
  const canSee = hasAny("attendance:read", "attendance:create");
  const canManage = has("attendance:update");
  const params = useLocalSearchParams<{ sectionId?: string }>();
  const { academicYear, yearPending, organizationId, schoolId } = useActiveContext();
  const [view, setView] = useState<AttendanceView>("mark");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  // Names a past session (ADR-066) and, with several branches, the branch.
  const meta = useBranchMeta();

  // Every section of the branch, and who marks it today (ADR-105). The tab
  // opens on the one asked for, else one this person can mark.
  const today = clampIsoDate(todayIso(), academicYear?.startDate, academicYear?.endDate);
  const markers = useMarkerSections(today);
  const sectionsQuery = markers.query;
  const rows = markers.data?.sections ?? [];
  const asked = params.sectionId ? markers.byId.get(params.sectionId) : undefined;
  const section = asked ?? firstSection(rows);
  const [requesting, setRequesting] = useState<{ row: MarkerSectionRow; date: string } | null>(null);
  const changed = useMarkersChanged();
  const cancelRequest = trpc.attendance.markers.cancelRequest.useMutation({
    onSuccess: () => changed(),
    onError: (error) => Alert.alert(copy.attendance.title, errorMessage(error)),
  });
  const waiting = trpc.attendance.markers.overview.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: academicYear?.id ?? "", date: today },
    { enabled: Boolean(canManage && organizationId && schoolId && academicYear), staleTime: 30_000 },
  );
  const askingCount = waiting.data?.requests.length ?? 0;

  // The chooser and the request sheet are never open together: two sheets
  // stacked fight over the back gesture. Sending brings the chooser back,
  // where the section now says what was asked.
  const sheets = (
    <>
      <SectionSheet
        visible={switcherOpen}
        rows={rows}
        currentId={section?.sectionId ?? ""}
        busyId={cancelRequest.isPending ? (rows.find((r) => r.request?.id === cancelRequest.variables?.requestId)?.sectionId ?? null) : null}
        onSelect={(id) => {
          setSwitcherOpen(false);
          if (id !== section?.sectionId) router.setParams({ sectionId: id });
        }}
        onRequest={(row) => {
          setSwitcherOpen(false);
          setRequesting({ row, date: today });
        }}
        onCancelRequest={(row) => {
          if (row.request) cancelRequest.mutate({ organizationId: organizationId ?? "", schoolId: schoolId ?? "", requestId: row.request.id });
        }}
        onDismiss={() => setSwitcherOpen(false)}
      />
      {requesting ? (
        <RequestSheet
          row={requesting.row}
          date={requesting.date}
          onClose={() => setRequesting(null)}
          onSent={() => {
            setRequesting(null);
            setSwitcherOpen(true);
          }}
        />
      ) : null}
    </>
  );

  // ADR-069: a session with no calendar shows set-up (admin) or a plain
  // note (teacher) instead of a marking screen that refuses every day.
  const overview = trpc.attendance.calendar.overview.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: academicYear?.id ?? "" },
    { enabled: Boolean(organizationId && schoolId && academicYear), staleTime: 60_000 },
  );
  const noCalendar = overview.data?.entries === 0;
  const tabSpace = useTabBarSpace();

  const yearState = academicYear ? "ready" : yearPending ? "loading" : "none";

  if (!canSee) {
    return (
      <Frame>
        <EmptyState
          icon="attendance"
          title={copy.attendance.noAccessTitle}
          message={copy.attendance.noAccessBody}
          testID="attendance-no-access"
        />
      </Frame>
    );
  }

  if (yearState === "loading" || (yearState === "ready" && sectionsQuery.isPending)) {
    return (
      <Frame>
        <Skeleton width={150} height={30} />
        <Skeleton width={220} height={16} style={styles.gapTopSm} />
        <View style={styles.skeletonBlock}>
          <Skeleton height={72} />
          <Skeleton height={56} />
          <Skeleton height={56} />
          <Skeleton height={56} />
        </View>
      </Frame>
    );
  }

  if (yearState === "none") {
    return (
      <Frame>
        <ThemedText variant="title">{copy.attendance.title}</ThemedText>
        <Card style={styles.gapTopLg}>
          <ThemedText variant="bodyStrong">{copy.session.noYearTitle}</ThemedText>
          <ThemedText variant="meta" style={styles.cardBody}>
            {copy.session.noYearBody}
          </ThemedText>
        </Card>
      </Frame>
    );
  }

  if (sectionsQuery.isError) {
    return (
      <Frame>
        <ThemedText variant="title">{copy.attendance.title}</ThemedText>
        <ErrorCard
          cause={sectionsQuery.error}
          onRetry={() => void sectionsQuery.refetch()}
          style={styles.gapTopLg}
          testID="attendance-sections-error"
        />
      </Frame>
    );
  }

  if (!section) {
    const who = copy.attendance.whoMarks;
    return (
      <Frame>
        <ThemedText variant="title">{copy.attendance.title}</ThemedText>
        <EmptyState
          icon="school"
          title={rows.length ? who.noneTitle : copy.classes.emptyTitle}
          message={rows.length ? who.noneBody : copy.classes.emptyBody}
          testID="attendance-no-sections"
        />
        {rows.length ? <CapsuleButton title={who.nonePick} onPress={() => setSwitcherOpen(true)} testID="attendance-see-sections" style={styles.centered} /> : null}
        {sheets}
      </Frame>
    );
  }

  const title = `${section.className} · ${section.sectionName}`;
  // The year's summary is for whoever may read the section, not a day's stand-in.
  const shownView: AttendanceView = section.canView ? view : "mark";

  // The title row: in Mark it scrolls away inside the panel (v2 mockup); in
  // Summary it stays on top with the full-width toggle, as before.
  const titleBlock = (
    <View>
      <View style={styles.titleBar}>
        <Pressable
          testID="attendance-section-switcher"
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityHint={copy.attendance.section.open}
          hitSlop={8}
          onPress={() => setSwitcherOpen(true)}
          style={styles.titleRow}
        >
          <ThemedText variant="title" numberOfLines={1} style={styles.titleText}>
            {title}
          </ThemedText>
          <AppIcon name="chevronDown" size={18} color={colors.chevron} />
        </Pressable>
        {canManage ? (
          <Pressable
            testID="attendance-manage-entry"
            accessibilityRole="button"
            accessibilityLabel={copy.attendance.manage.open}
            accessibilityHint={copy.attendance.manage.openHint}
            hitSlop={8}
            onPress={() =>
              router.push({
                pathname: "/attendance/manage",
                params: { sectionId: section.sectionId },
              })
            }
            style={({ pressed }) => [styles.gear, pressed ? styles.gearPressed : null]}
          >
            <AppIcon name="settings" size={20} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {meta ? (
        <ThemedText variant="meta" numberOfLines={1} testID="attendance-meta">
          {meta}
        </ThemedText>
      ) : null}
      {askingCount > 0 ? (
        <Pressable
          testID="attendance-asking"
          accessibilityRole="button"
          onPress={() => router.push("/attendance/manage/who-marks")}
          style={({ pressed }) => [styles.asking, pressed ? styles.askingPressed : null]}
        >
          <AppIcon name="personAdd" size={18} color={colors.tone.caution.fg} />
          <ThemedText variant="bodyStrong" color={colors.tone.caution.fg} style={styles.flex}>
            {copy.attendance.whoMarks.askingBanner(askingCount)}
          </ThemedText>
          <ThemedText variant="chip" color={colors.tone.caution.fg}>
            {copy.attendance.whoMarks.see}
          </ThemedText>
          <AppIcon name="chevronRight" size={16} color={colors.tone.caution.fg} />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      {shownView === "summary" ? (
        <View style={styles.head}>
          {titleBlock}
          <ViewToggle value={view} onChange={setView} />
        </View>
      ) : null}
      <View style={styles.flex}>
        <PanelFrame visible={shownView === "mark" && noCalendar}>
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabSpace }]}>
            {titleBlock}
            <View style={styles.setupGap}>
              <SetupPrompt canManage={canManage} sessionName={academicYear?.name ?? ""} />
            </View>
          </ScrollView>
        </PanelFrame>
        <PanelFrame visible={shownView === "mark" && !noCalendar}>
          <MarkingPanel
            key={`mark-${section.sectionId}-${academicYear?.id}`}
            sectionId={section.sectionId}
            head={titleBlock}
            viewToggle={section.canView ? <ViewToggle value={view} onChange={setView} compact /> : null}
            onRequest={(row, date) => setRequesting({ row, date })}
          />
        </PanelFrame>
        {section.canView ? (
          <PanelFrame visible={shownView === "summary"}>
            <SummaryPanel
              key={`summary-${section.sectionId}-${academicYear?.id}`}
              sectionId={section.sectionId}
              visible={shownView === "summary"}
              onStartMarking={() => setView("mark")}
            />
          </PanelFrame>
        ) : null}
      </View>
      {sheets}
    </SafeAreaView>
  );
}

/**
 * One panel's slot. The inactive panel keeps its state (draft, scroll) but is
 * display-hidden and closed to assistive tech, so nothing invisible is
 * reachable and nothing visible is stale.
 */
function PanelFrame({ visible, children }: { visible: boolean; children: ReactNode }) {
  return (
    <View
      style={[styles.flex, visible ? null : styles.hidden]}
      pointerEvents={visible ? "auto" : "none"}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
    >
      {children}
    </View>
  );
}

/** The plain scroller every pre-section state lives in. */
function Frame({ children }: { children: ReactNode }) {
  const tabSpace = useTabBarSpace();
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabSpace }]}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  flex: {
    flex: 1,
  },
  hidden: {
    display: "none",
  },
  head: {
    paddingHorizontal: gutter,
    paddingTop: spacing.md,
  },
  titleBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  titleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  asking: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.tone.caution.bg,
  },
  askingPressed: { opacity: 0.7 },
  centered: { alignSelf: "center", marginTop: spacing.lg },
  gear: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
  },
  gearPressed: {
    backgroundColor: colors.field,
  },
  titleText: {
    flexShrink: 1,
  },
  setupGap: { marginTop: spacing.lg },
  content: {
    paddingHorizontal: gutter,
    paddingTop: spacing.md,
  },
  skeletonBlock: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  gapTopSm: {
    marginTop: spacing.sm,
  },
  gapTopLg: {
    marginTop: spacing.lg,
  },
  cardBody: {
    marginTop: spacing.xs,
  },
});
