import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";
import type { ReactNode } from "react";

import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SectionLabel } from "../../components/section-label";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { FamilyCodeSheet } from "./family-code-sheet";
import { guardianRelationLabel } from "./people-logic";

type PortalStatus = inferRouterOutputs<AppRouter>["portalAccess"]["status"][number];
type GuardianRow = inferRouterOutputs<AppRouter>["guardian"]["list"][number];

/** "19 Feb" in the school's time. */
function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

/**
 * The family app for one student (ADR-097): each parent's state, a joining
 * code to send (WhatsApp), and revoke. Staff never see or set a password; the
 * parent joins with the phone and the code and chooses their own.
 */
export function PortalAccessScreen() {
  const { studentId } = useLocalSearchParams<{ studentId?: string }>();
  const { organizationId, schoolId, ready } = useActiveContext();
  const { has } = usePermissions();
  const words = copy.people.portal;

  const canActivate = has("portal_access:activate");
  const canRevoke = has("portal_access:change_phone");

  const [coding, setCoding] = useState<GuardianRow | null>(null);
  const [revokeError, setRevokeError] = useState<unknown>(null);
  const [revokingUserId, setRevokingUserId] = useState<string | null>(null);

  const enabled = ready && Boolean(organizationId) && canActivate && Boolean(studentId);
  const status = trpc.portalAccess.status.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "", studentId: studentId ?? "" },
    { enabled },
  );
  const guardians = trpc.guardian.list.useQuery(
    { organizationId: organizationId ?? "", id: studentId ?? "" },
    { enabled },
  );

  const utils = trpc.useUtils();
  const revokeLink = trpc.portalAccess.revokeLink.useMutation();

  const confirmRevoke = (row: PortalStatus) => {
    Alert.alert(words.revokeConfirmTitle, words.revokeConfirmBody, [
      { text: copy.common.cancel, style: "cancel" },
      { text: words.revokeConfirm, style: "destructive", onPress: () => void revoke(row) },
    ]);
  };

  const revoke = async (row: PortalStatus) => {
    if (!organizationId || !studentId) return;
    setRevokeError(null);
    setRevokingUserId(row.userId);
    try {
      await revokeLink.mutateAsync({
        organizationId,
        schoolId: schoolId ?? "",
        studentId,
        userId: row.userId,
      });
      await utils.portalAccess.status.invalidate({ studentId });
    } catch (error) {
      setRevokeError(error);
    } finally {
      setRevokingUserId(null);
    }
  };

  const frame = (children: ReactNode) => (
    <ScreenFrame
      title={words.title}
      meta={words.detail}
      backAccessibilityLabel={copy.common.back}
      titleTestID="portal-title"
    >
      {children}
    </ScreenFrame>
  );

  if (!ready || !organizationId) return frame(<Skeleton height={220} />);

  if (!canActivate) {
    return frame(
      <EmptyState
        icon="shield"
        title={copy.people.deniedPortalTitle}
        message={copy.people.deniedPortalBody}
        testID="portal-denied"
      />,
    );
  }

  if (status.isPending || guardians.isPending) {
    return frame(
      <View style={styles.skeleton} accessibilityLabel={copy.people.loading}>
        <Skeleton height={28} width="52%" />
        <Skeleton height={120} />
      </View>,
    );
  }

  if (status.isError || guardians.isError) {
    return frame(
      <ErrorCard
        cause={status.error ?? guardians.error}
        onRetry={() => {
          void status.refetch();
          void guardians.refetch();
        }}
        testID="portal-error"
      />,
    );
  }

  const links = status.data ?? [];
  const parents = (guardians.data ?? []).filter((row) => !row.endedOn);
  const linkOf = (g: GuardianRow) =>
    links.find((l) => l.guardianId === g.id) ?? links.find((l) => !l.guardianId && l.username === g.phone) ?? null;
  const matched = new Set(parents.map(linkOf).filter(Boolean).map((l) => l!.userId));
  const others = links.filter((l) => !matched.has(l.userId));

  const stateText = (link: PortalStatus | null, g?: GuardianRow) => {
    if (g && !g.canAccessPortal) return words.off;
    if (!link) return words.none;
    if (link.revokedAt) return words.revoked;
    if (link.isActive && link.hasCredential) return words.joined;
    if (link.codeExpiresAt) return words.codeSent(shortDate(link.codeExpiresAt));
    return words.pending;
  };

  return frame(
    <View style={styles.body}>
      <Notice tone="neutral" message={words.addBody} />
      <SectionLabel>{words.parentsLabel}</SectionLabel>
      {parents.length === 0 ? (
        <Card>
          <ThemedText variant="meta">{words.noParents}</ThemedText>
        </Card>
      ) : (
        <Card padless>
          {parents.map((g, index) => {
            const link = linkOf(g);
            const live = link && !link.revokedAt ? link : null;
            return (
              <View key={g.id} style={[styles.row, index > 0 ? styles.rowDivider : null]} testID={`portal-parent-${index}`}>
                <View style={styles.rowText}>
                  <ThemedText variant="name" numberOfLines={1}>
                    {[g.firstName, g.lastName].filter(Boolean).join(" ")}
                  </ThemedText>
                  <ThemedText variant="meta" numberOfLines={1}>
                    {guardianRelationLabel(g.relation)} · {g.phone}
                  </ThemedText>
                  <ThemedText variant="meta" testID={`portal-parent-state-${index}`}>
                    {stateText(link, g)}
                  </ThemedText>
                </View>
                {g.canAccessPortal || (live?.isActive && canRevoke) ? (
                  <View style={styles.actions}>
                    {g.canAccessPortal ? (
                      <CapsuleButton
                        title={live?.hasCredential ? words.newCode : words.sendCode}
                        icon="key"
                        size="compact"
                        onPress={() => setCoding(g)}
                        testID={`portal-send-code-${index}`}
                      />
                    ) : null}
                    {live?.isActive && canRevoke ? (
                      <CapsuleButton
                        title={words.revokeAction}
                        variant="destructive"
                        size="compact"
                        onPress={() => confirmRevoke(live)}
                        loading={revokingUserId === live.userId}
                        testID={`portal-revoke-${index}`}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      )}

      {others.length > 0 ? (
        <>
          <SectionLabel>{words.otherLabel}</SectionLabel>
          <Card padless>
            {others.map((row, index) => (
              <View key={row.userId} style={[styles.row, index > 0 ? styles.rowDivider : null]} testID={`portal-row-${index}`}>
                <View style={styles.rowText}>
                  <ThemedText variant="name" numberOfLines={1}>
                    {row.username}
                  </ThemedText>
                  <ThemedText variant="meta">{stateText(row)}</ThemedText>
                </View>
                {row.isActive && canRevoke ? (
                  <CapsuleButton
                    title={words.revokeAction}
                    variant="destructive"
                    size="compact"
                    onPress={() => confirmRevoke(row)}
                    loading={revokingUserId === row.userId}
                    testID={`portal-other-revoke-${index}`}
                  />
                ) : null}
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {revokeError ? (
        <Notice tone="critical" message={toFriendlyError(revokeError).message} testID="portal-revoke-error" />
      ) : null}

      {coding && studentId ? (
        <FamilyCodeSheet
          organizationId={organizationId}
          schoolId={schoolId ?? ""}
          studentId={studentId}
          guardianId={coding.id}
          name={coding.firstName}
          onClose={() => setCoding(null)}
        />
      ) : null}
    </View>,
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.sm,
  },
  skeleton: {
    gap: spacing.md,
  },
  row: {
    minHeight: 64,
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  rowText: {
    gap: spacing.xxs,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
});
