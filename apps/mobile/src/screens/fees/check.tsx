import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { router, useFocusEffect, type Href } from "expo-router";

import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext, useBranchMeta } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { useSessionOpen } from "../../hooks/use-session-open";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { checkDetail, feesCheckCopy as words, isMoneyKind, titleOfGroup } from "../../lib/fees-check-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import type { FeesCheck } from "./types";

type Kind = FeesCheck["groups"][number]["kind"];
type Item = FeesCheck["groups"][number]["items"][number];

const SHOWN = 5;

/** Where each problem is put right. */
function openFix(kind: Kind, item: Item) {
  switch (kind) {
    case "class_no_plan":
      return router.push("/fees/setup/structures");
    case "not_started":
    case "dues_missing":
      return router.push("/fees/setup");
    case "periods_missing":
    case "retired_type":
      return router.push(`/fees/setup/structures/${item.structureId}` as Href);
    case "no_class":
    case "same_child":
    case "no_phone":
      return router.push(`/students/${item.studentId}` as Href);
    default:
      return router.push({
        pathname: "/fees/student/[studentId]",
        params: { studentId: item.studentId ?? "", studentName: item.name },
      });
  }
}

/**
 * Fees check: what quietly loses money without anything being broken. Each one
 * says who, why and where to fix it. "This is intended" is for a free seat or a
 * month the school never charges.
 */
export function FeesCheckScreen() {
  const { organizationId, schoolId, academicYear, yearPending, ready } = useActiveContext();
  const branchName = useBranchMeta();
  const { has } = usePermissions();
  const sessionOpen = useSessionOpen();
  const canRead = has("fee_structure:read");
  const canMark = has("fee_structure:update") && sessionOpen;
  const enabled = ready && canRead && Boolean(organizationId && schoolId && academicYear);
  const input = {
    organizationId: organizationId ?? "",
    schoolId: schoolId ?? "",
    academicYearId: academicYear?.id ?? "",
  };
  const check = trpc.fees.check.list.useQuery(input, { enabled });
  const utils = trpc.useUtils();
  const intend = trpc.fees.check.intend.useMutation();
  const undo = trpc.fees.check.undo.useMutation();
  const busy = intend.isPending || undo.isPending;
  const [opened, setOpened] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  // Most of these are fixed on the screens it opens.
  useFocusEffect(
    useCallback(() => {
      if (enabled) void utils.fees.check.list.invalidate();
    }, [enabled, utils]),
  );

  const save = async (action: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await action();
    } catch (cause) {
      setProblem(toFriendlyError(cause).message);
    }
    await utils.fees.check.list.invalidate();
  };

  const frame = (children: ReactNode) => (
    <ScreenFrame
      title={words.title}
      meta={branchName}
      backAccessibilityLabel={copy.common.back}
      onRefresh={enabled ? () => void check.refetch() : undefined}
      refreshing={check.isRefetching}
      titleTestID="fees-check-title"
    >
      {children}
    </ScreenFrame>
  );

  if (!canRead) {
    return frame(
      <EmptyState icon="lock" title={copy.fees.setup.deniedTitle} message={copy.fees.setup.deniedBody} testID="fees-check-denied" />,
    );
  }
  if (ready && !yearPending && !academicYear) {
    return frame(
      <EmptyState icon="calendar" title={copy.fees.noYearTitle} message={copy.fees.noYearBody} testID="fees-check-no-year" />,
    );
  }
  if (check.error && !check.data) {
    return frame(<ErrorCard cause={check.error} onRetry={() => void check.refetch()} testID="fees-check-error" />);
  }
  if (!check.data) {
    return frame(
      <View style={styles.body}>
        <Skeleton height={140} />
        <Skeleton height={140} />
      </View>,
    );
  }

  const { groups, intended } = check.data;
  const showIntended = opened.includes("intended");
  const open = (key: string) => setOpened((current) => [...current, key]);

  return frame(
    <View style={styles.body}>
      <ThemedText variant="meta">{words.intro}</ThemedText>
      {problem ? <Notice tone="critical" message={problem} testID="fees-check-problem" /> : null}
      {groups.length === 0 ? (
        <EmptyState icon="check" title={words.allGoodTitle} message={words.allGood} testID="fees-check-empty" />
      ) : null}

      {groups.map((group) => {
        const all = opened.includes(group.kind);
        const rows = all ? group.items : group.items.slice(0, SHOWN);
        const kind = words.kinds[group.kind];
        return (
          <Card key={group.kind} padless style={styles.card} testID={`fees-check-${group.kind}`}>
            <View style={styles.head}>
              <ThemedText variant="bodyStrong" color={isMoneyKind(group.kind) ? colors.tone.critical.fg : colors.ink}>
                {titleOfGroup(group)}
              </ThemedText>
              <ThemedText variant="meta">{kind.why}</ThemedText>
            </View>
            {rows.map((item) => (
              <View key={item.id} style={styles.row}>
                {group.kind === "dues_missing" ? null : (
                  <View>
                    <ThemedText variant="bodyStrong" numberOfLines={1}>
                      {item.name}
                    </ThemedText>
                    <ThemedText variant="meta">{checkDetail(group.kind, item)}</ThemedText>
                  </View>
                )}
                <View style={styles.actions}>
                  <CapsuleButton
                    title={kind.fix}
                    size="mini"
                    onPress={() => openFix(group.kind, item)}
                    testID={`fees-check-fix-${item.id}`}
                  />
                  {canMark && group.kind !== "dues_missing" ? (
                    <CapsuleButton
                      title={words.intend}
                      variant="secondary"
                      size="mini"
                      disabled={busy}
                      onPress={() => {
                        const { kind: marked } = group;
                        if (marked === "dues_missing") return;
                        void save(() =>
                          intend.mutateAsync({ ...input, data: { kind: marked, id: item.id, fingerprint: item.fingerprint } }),
                        );
                      }}
                      testID={`fees-check-intend-${item.id}`}
                    />
                  ) : null}
                </View>
              </View>
            ))}
            {!all && group.items.length > SHOWN ? (
              <View style={styles.row}>
                <CapsuleButton
                  title={words.showAll(group.count)}
                  variant="secondary"
                  size="mini"
                  onPress={() => open(group.kind)}
                  testID={`fees-check-all-${group.kind}`}
                />
              </View>
            ) : null}
            {all && group.count > group.items.length ? (
              <ThemedText variant="meta" style={styles.row}>
                {words.more(group.count - group.items.length)}
              </ThemedText>
            ) : null}
          </Card>
        );
      })}

      {intended.length > 0 && !showIntended ? (
        <CapsuleButton
          title={words.intended(intended.length)}
          variant="secondary"
          size="compact"
          onPress={() => open("intended")}
          testID="fees-check-intended-open"
        />
      ) : null}
      {intended.length > 0 && showIntended ? (
        <Card padless style={styles.card} testID="fees-check-intended">
          <View style={styles.head}>
            <ThemedText variant="bodyStrong">{words.intended(intended.length)}</ThemedText>
          </View>
          {intended.map((item) => (
            <View key={`${item.kind}:${item.id}`} style={styles.row}>
              <ThemedText variant="bodyStrong" numberOfLines={1}>
                {item.name}
              </ThemedText>
              <ThemedText variant="meta">
                {[words.kinds[item.kind].title(1), checkDetail(item.kind, item)].filter(Boolean).join(" · ")}
              </ThemedText>
              {canMark ? (
                <View style={styles.actions}>
                  <CapsuleButton
                    title={words.putBack}
                    variant="secondary"
                    size="mini"
                    disabled={busy}
                    onPress={() => void save(() => undo.mutateAsync({ ...input, kind: item.kind, id: item.id }))}
                    testID={`fees-check-back-${item.id}`}
                  />
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}
    </View>,
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md },
  card: { overflow: "hidden" },
  head: { gap: 2, padding: spacing.lg },
  row: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
