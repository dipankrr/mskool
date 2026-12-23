import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { ErrorCard } from "../../components/error-card";
import { useActiveBranchName, useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { BAND_MUTED } from "./look";
import { Group, Row, SettingsScreen, useRun } from "./parts";

type Kind = inferRouterOutputs<AppRouter>["notificationText"]["get"]["kinds"][number];

/**
 * Settings → What goes out: each notification this branch sends, on or off.
 * Changing the words stays on the web desk (ADR-094, ADR-098).
 */
export function WhatGoesOutScreen() {
  const { organizationId, schoolId } = useActiveContext();
  const { has } = usePermissions();
  const branch = useActiveBranchName();
  const allowed = has("school_settings:update");
  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };
  const q = trpc.notificationText.get.useQuery(scope, { enabled: allowed && Boolean(organizationId && schoolId) });
  const kinds = q.data?.kinds;
  const on = kinds?.filter((k) => k.on).length ?? 0;
  return (
    <SettingsScreen
      title="What goes out"
      testID="settings-what-goes-out"
      band={kinds ? <Text style={styles.sub}>{`${on} of ${kinds.length} on${branch ? ` · for ${branch}` : ""}`}</Text> : undefined}
    >
      {!allowed ? (
        <Text style={styles.note}>Your role can&apos;t change these.</Text>
      ) : kinds ? (
        <Kinds kinds={kinds} scope={scope} branch={branch} />
      ) : q.error ? (
        <View style={styles.pad}>
          <ErrorCard cause={q.error} onRetry={() => void q.refetch()} />
        </View>
      ) : (
        <ActivityIndicator style={styles.wait} color={colors.muted} />
      )}
    </SettingsScreen>
  );
}

const GROUPS: { key: Kind["category"]; title: string }[] = [
  { key: "attendance", title: "Attendance" },
  { key: "homework", title: "Homework" },
  { key: "fees", title: "Fees" },
  { key: "results", title: "Results & exams" },
  { key: "school", title: "School" },
  { key: "account", title: "Account" },
  { key: "staff", title: "Staff" },
];

/** Inside the screen, so its saves can speak through the screen's toast. */
function Kinds({ kinds, scope, branch }: { kinds: Kind[]; scope: { organizationId: string; schoolId: string }; branch: string | null }) {
  const run = useRun();
  const utils = trpc.useUtils();
  const setOn = trpc.notificationText.setOn.useMutation();
  return (
    <>
      {GROUPS.map((g) => (
        <Group key={g.key} title={g.title}>
          {kinds
            .filter((k) => k.category === g.key)
            .map((k) => (
              <Row
                key={k.kind}
                id={k.kind}
                kind="toggle"
                label={k.name}
                sub={k.about}
                on={k.on}
                onToggle={(on) =>
                  run(setOn.mutateAsync({ ...scope, kind: k.kind, on }), branch).then(() => utils.notificationText.get.invalidate(scope))
                }
              />
            ))}
        </Group>
      ))}
      <Text style={styles.note}>Changing what a message says is done on the web.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  sub: { color: BAND_MUTED, fontFamily: fontFamily.regular, fontSize: fontSize.small },
  note: { paddingHorizontal: 22, paddingTop: 14, color: colors.muted, fontFamily: fontFamily.regular, fontSize: fontSize.fine, lineHeight: 18 },
  pad: { padding: spacing.lg },
  wait: { marginTop: 48 },
});
