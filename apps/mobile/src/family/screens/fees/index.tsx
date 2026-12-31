import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useConnection } from "../../../lib/connection";
import { todayIso } from "../../../lib/format";
import { trpc } from "../../../lib/trpc";
import { childClass, useFamilyChild } from "../../child-context";
import type { FamilyChild } from "../../child-context";
import { feesTop } from "../../lib/fees";
import { useFamilyTheme } from "../../theme";
import { FBox, FSkeleton, FSkyError, FSkyScreen, FText, useFamilyTabBarSpace } from "../../ui";
import { useFeeDocument } from "./use-fee-document";
import { FeesView } from "./view";

/**
 * Family Fees: the same figures as the school's own student fee page, read
 * only (owner F1 to F4). Fees are paid at the school, so there is no button
 * to pay. This file fetches; `view.tsx` draws.
 */
export function FamilyFees() {
  const { child, children, select } = useFamilyChild();
  if (!child) return <FeesLoading />;
  // Another child starts afresh: closed sheets, their own payments.
  return <ChildFees key={child.studentId} child={child} family={children} onChild={select} />;
}

function ChildFees({ child, family, onChild }: { child: FamilyChild; family: FamilyChild[]; onChild: (studentId: string) => void }) {
  const { t } = useTranslation("fees");
  const { t: tc } = useTranslation();
  const { t: tf } = useTranslation("family");
  const { sky } = useFamilyTheme();
  const space = useFamilyTabBarSpace();
  const { studentId } = child;
  const today = todayIso();

  const connected = useConnection() === "ok";
  const summary = trpc.portalFees.summary.useQuery({ studentId });
  const data = summary.data;
  const others = family.filter((c) => c.studentId !== studentId);
  // After this child's own fees, which come first.
  const otherFees = trpc.useQueries((q) => others.map((c) => q.portalFees.summary({ studentId: c.studentId }, { enabled: data !== undefined })));

  const statement = useFeeDocument();
  const receipt = useFeeDocument();

  if (!data) {
    return <FeesLoading error={summary.isError ? summary.error : undefined} refreshing={summary.isRefetching} onRetry={() => void summary.refetch()} />;
  }

  const nameOf = (c: FamilyChild) => (c.sectionName ? t("childSection", { name: c.firstName, class: c.className, section: c.sectionName }) : t("child", { name: c.firstName, class: c.className }));
  return (
    <FeesView
      data={data}
      today={today}
      child={family.length > 1 ? nameOf(child) : null}
      childItems={family.map((c) => ({ key: c.studentId, label: c.name, note: childClass(tf, c), selected: c.studentId === studentId }))}
      siblings={others.map((c, i) => {
        const theirs = otherFees[i]?.data;
        return { id: c.studentId, name: c.firstName, photo: c.photo?.thumbUrl ?? c.photo?.url ?? null, className: childClass(tf, c), top: theirs ? feesTop(theirs, today) : null };
      })}
      onChild={onChild}
      statement={{ busy: statement.busy, error: statement.error, share: () => void statement.share({ kind: "statement", studentId }, t("statement")) }}
      receipt={{
        busy: receipt.busy,
        error: receipt.error,
        share: (paymentId) => void receipt.share({ kind: "receipt", studentId, paymentId }, t("receipt.shareTitle")),
        print: (paymentId) => void receipt.print({ kind: "receipt", studentId, paymentId }),
      }}
      notice={
        !connected || summary.isError ? (
          <FText variant="skyNoteStrong" tint={sky.white} align="center" style={styles.offline}>
            {tc("offline")}
          </FText>
        ) : undefined
      }
      onRefresh={() => {
        void summary.refetch();
        for (const q of otherFees) void q.refetch();
      }}
      refreshing={summary.isRefetching}
      bottomSpace={space}
    />
  );
}

/** The page's shape while it loads, or what went wrong. */
export function FeesLoading({ error, onRetry, refreshing }: { error?: unknown; onRetry?: () => void; refreshing?: boolean }) {
  const { t: tf } = useTranslation("family");
  const { sky } = useFamilyTheme();
  const space = useFamilyTabBarSpace();
  const failed = error !== undefined && onRetry !== undefined;
  return (
    <FSkyScreen
      testID="family-fees-loading"
      hue="blue"
      bottomSpace={space}
      onRefresh={failed ? onRetry : undefined}
      refreshing={refreshing}
      top={
        <View style={styles.loadingTop}>
          <FText variant="skyTitle" tint={sky.white} accessibilityRole="header">
            {tf("tabs.fees")}
          </FText>
        </View>
      }
    >
      {failed ? (
        <FSkyError cause={error} onRetry={onRetry} />
      ) : (
        <>
          <FBox style={styles.loading}>
            <FSkeleton onSky width="45%" height={22} radius="sm" />
            <FSkeleton onSky height={40} radius="sm" />
            <FSkeleton onSky height={40} radius="sm" />
            <FSkeleton onSky height={40} radius="sm" />
          </FBox>
          <FBox style={[styles.loading, styles.gap]}>
            <FSkeleton onSky width="35%" height={22} radius="sm" />
            <FSkeleton onSky height={290} radius="lg" />
          </FBox>
        </>
      )}
    </FSkyScreen>
  );
}

const styles = StyleSheet.create({
  loadingTop: { minHeight: 186, paddingHorizontal: 4, paddingTop: 7 },
  loading: { padding: 20, gap: 16 },
  gap: { marginTop: 12 },
  offline: { marginTop: 8 },
});
