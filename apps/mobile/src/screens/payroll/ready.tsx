import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";
import { Frame } from "../staff-days/ready";
import { payrollCopy as c } from "./copy";
import { usePayInfo, usePayScope } from "./data";
import type { PayrollInfo } from "./data";
import { PayrollSetup } from "./setup";

export type PayReady = PayrollInfo & { settings: NonNullable<PayrollInfo["settings"]>; nextMonth: NonNullable<PayrollInfo["nextMonth"]> };

/** A month whose day has come but that the nightly job hasn't added yet is added here, once (T1). */
export function useCatchUp(info: PayrollInfo | undefined) {
  const { scope } = usePayScope();
  const utils = trpc.useUtils();
  const { mutateAsync } = trpc.payroll.addDueMonths.useMutation();
  const tried = useRef("");
  const behind = info?.overdueMonths.join(",") ?? "";
  const { organizationId, schoolId } = scope;
  useEffect(() => {
    const key = `${schoolId}|${behind}`;
    if (!behind || tried.current === key) return;
    tried.current = key;
    mutateAsync({ organizationId, schoolId })
      .then(() => utils.payroll.invalidate())
      .catch(() => undefined);
  }, [behind, organizationId, schoolId, mutateAsync, utils]);
}

/** Every payroll page stands behind this: no permission, not set up, loading, or ready. */
export function PayrollReady({ title, children }: { title: string; children: (info: PayReady) => ReactNode }) {
  const { can, here } = usePayScope();
  const info = usePayInfo();
  useCatchUp(info.data);
  if (!can.read || !here) {
    return (
      <Frame title={title}>
        <EmptyState icon="lock" title={here ? c.denied : c.noBranch} message={c.deniedSub} />
      </Frame>
    );
  }
  const data = info.data;
  if (data?.settings && data.nextMonth) return <>{children({ ...data, settings: data.settings, nextMonth: data.nextMonth })}</>;
  if (data) return <PayrollSetup today={data.today} />;
  return (
    <Frame title={title}>
      {info.error ? (
        <ErrorCard cause={info.error} onRetry={() => void info.refetch()} />
      ) : (
        <View style={styles.loading}>
          <Skeleton height={150} />
          <Skeleton height={420} />
        </View>
      )}
    </Frame>
  );
}

const styles = StyleSheet.create({ loading: { gap: spacing.md } });
