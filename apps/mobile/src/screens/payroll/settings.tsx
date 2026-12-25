import type { AppRouter } from "@repo/trpc";
import type { inferRouterInputs } from "@trpc/server";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { usePermissions } from "../../hooks/use-permissions";
import { roleLabel } from "../../lib/labels";
import { useAhead } from "../../hooks/use-ahead";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";
import { CopyBranch } from "../staff-days/copy-branch";
import { dayShort, useSave } from "../staff-days/data";
import { Big, CardBox, Face, Hint, Line, Pills, Refusal, Section, Sheet, SmallButton, Toggle, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { monthAndYear, usePayScope } from "./data";
import { DueDay, readDay } from "./due-day";
import type { PayWay } from "./data";
import { dueDate, noteLine, rupees, shiftMonth } from "./logic";
import { ChoiceRow } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";

const t = c.settings;
type Change = Omit<inferRouterInputs<AppRouter>["payroll"]["updateSettings"], "organizationId" | "schoolId">;

export function PaySettingsScreen() {
  return <PayrollReady title={t.title}>{(info) => <Settings info={info} />}</PayrollReady>;
}

function Settings({ info }: { info: PayReady }) {
  const { scope, can } = usePayScope();
  const canOpenRoles = usePermissions().has("role_permission:read");
  const utils = trpc.useUtils();
  const access = trpc.payroll.access.useQuery(scope);
  const update = trpc.payroll.updateSettings.useMutation();
  const others = trpc.payroll.copySources.useQuery(scope, { enabled: can.manage, staleTime: 60_000 });
  const copyFrom = trpc.payroll.copySettingsFrom.useMutation();
  const { pending, error, save } = useSave();
  const [day, setDay] = useState(String(info.settings.dueDay));
  const [first, setFirst] = useState(info.settings.firstMonth);
  const [to, setTo] = useState<PayWay | null>(null);
  const { way, nextWay } = info.settings;
  const full = way === "full" || nextWay?.way === "full";
  const locked = !can.manage || pending;
  const change = (part: Change) => save(() => update.mutateAsync({ ...scope, ...part }));
  const n = readDay(day);
  const now = info.today.slice(0, 7);
  const firsts = [...new Set([info.settings.firstMonth, shiftMonth(now, -1), now, shiftMonth(now, 1)])].sort();
  const changed = n !== info.settings.dueDay || first !== info.settings.firstMonth;
  const next = nextWay?.way === "track" ? nextWay.month : info.latestMonth ? info.nextMonth.month : first;

  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footer={changed && can.manage ? <Big title={c.save} loading={pending} disabled={n === null} onPress={() => void save(() => update.mutateAsync({ ...scope, dueDay: n!, ...(first !== info.settings.firstMonth ? { firstMonth: first } : {}) }))} testID="pay-settings-save" /> : undefined}
    >
      <Section title={t.how} style={styles.top}>
        <CardBox>
          <View accessibilityRole="radiogroup" accessibilityLabel={t.how}>
            {(["track", "full"] as const).map((v) => (
              <ChoiceRow key={v} last={v === "full"} title={t[v]} sub={t[`${v}Sub`]} on={v === way} disabled={locked || Boolean(nextWay)} onPress={() => (v === way ? undefined : setTo(v))} testID={`way-${v}`} />
            ))}
          </View>
        </CardBox>
        {nextWay ? (
          <CardBox style={styles.note}>
            <ThemedText variant="bodyStrong">{t.nextWay(t[nextWay.way], monthAndYear(nextWay.month))}</ThemedText>
            {can.manage ? <SmallButton title={t.undoWay} disabled={pending} onPress={() => void change({ way })} testID="way-undo" /> : null}
          </CardBox>
        ) : null}
      </Section>
      {full ? <FullSettings info={info} locked={locked} change={change} /> : null}
      {way === "full" && !nextWay ? null : (
        <Section title={t.day}>
          {can.manage ? <DueDay value={day} onChange={setDay} /> : null}
          {n === null ? null : <Hint>{t.daySub(monthOnly(next), dayShort(dueDate(next, n)))}</Hint>}
        </Section>
      )}
      <Section title={t.first}>
        {info.latestMonth || !can.manage ? (
          <>
            <CardBox>
              <Line last title={monthAndYear(info.settings.firstMonth)} />
            </CardBox>
            <Hint>{t.firstLocked}</Hint>
          </>
        ) : (
          <Pills scroll value={first} onChange={setFirst} options={firsts.map((m) => ({ value: m, label: monthOnly(m) }))} testIDPrefix="first" />
        )}
      </Section>
      <Refusal text={error} />
      <CopyBranch
        branches={others.data}
        body={c.copyBranch}
        onCopy={async (fromSchoolId) => {
          await copyFrom.mutateAsync({ ...scope, fromSchoolId });
          setDay(String((await utils.payroll.info.fetch(scope)).settings?.dueDay ?? n ?? 1));
        }}
      />
      <Section title={t.who}>
        {access.data ? (
          <CardBox>
            {access.data.map((a, i) => (
              <Line key={`${a.name}|${a.role}`} last={!canOpenRoles && i === access.data.length - 1} leading={<Face name={a.name} group="office" />} title={a.name} lines={1} sub={`${roleLabel(a.role)}. ${noteLine((["read", "manage", "pay"] as const).map((k) => (a[k] ? t.can[k] : null))) ?? ""}`} />
            ))}
            {canOpenRoles ? <Line last title={t.openRoles} onPress={() => router.push("/roles")} testID="open-roles" /> : null}
          </CardBox>
        ) : access.error ? (
          <ErrorCard cause={access.error} onRetry={() => void access.refetch()} />
        ) : (
          <Skeleton height={140} />
        )}
        <Hint>{t.whoNote}</Hint>
      </Section>
      {to ? <SwitchSheet to={to} from={info.settings.wayChangesFrom} onClose={() => setTo(null)} /> : null}
    </ScreenFrame>
  );
}

/** Changing the way is a decision about the coming months, so it says which ones first. */
function SwitchSheet({ to, from, onClose }: { to: PayWay; from: string; onClose: () => void }) {
  const { scope } = usePayScope();
  const update = trpc.payroll.updateSettings.useMutation();
  const { pending, error, save } = useSave(onClose);
  return (
    <Sheet
      title={t.switchTitle[to](monthOnly(from))}
      onClose={onClose}
      locked={pending}
      testID="switch-way"
      footer={
        <>
          <Big title={t.switchSave} loading={pending} onPress={() => void save(() => update.mutateAsync({ ...scope, way: to }))} testID="switch-go" />
          <Big title={c.cancel} tone="plain" disabled={pending} onPress={onClose} />
        </>
      }
    >
      <Hint>{t.switchBody[to]}</Hint>
      <Refusal text={error} />
    </Sheet>
  );
}

const EXAMPLE = 36_000;
const twoDays = (days: number) => `−${rupees(`${Math.round((EXAMPLE / days) * 2)}.00`)}`;

/** What only matters once unpaid days change the pay (frame 44). Each answer shows what it does to one salary, so the choice is easy to judge. */
function FullSettings({ info, locked, change: save }: { info: PayReady; locked: boolean; change: (part: Change) => Promise<unknown> }) {
  const { shown, showWhile } = useAhead(info.settings);
  const { dayBasis, unpaidFrom, unusedLeaveTypeId } = shown;
  const change = (part: Pick<Change, "dayBasis" | "unpaidFrom" | "unusedLeaveTypeId">) => void showWhile(part, save(part));
  const types = info.payOutTypes;
  const basis = [
    ["month", t.basisMonth, t.basisMonthSub, 30],
    ["fixed_30", t.basis30, t.basis30Sub, 30],
    ["fixed_26", t.basis26, t.basis26Sub, 26],
  ] as const;
  return (
    <>
      <Section title={t.basis}>
        <CardBox>
          <View accessibilityRole="radiogroup" accessibilityLabel={t.basis}>
            {basis.map(([value, title, sub, days], i) => (
              <ChoiceRow key={value} last={i === basis.length - 1} title={title} sub={sub} aside={twoDays(days)} on={value === dayBasis} disabled={locked} onPress={() => (value === dayBasis ? undefined : change({ dayBasis: value }))} testID={`basis-${value}`} />
            ))}
          </View>
        </CardBox>
        <Hint>{t.example(rupees(`${EXAMPLE}.00`))}</Hint>
        {info.settings.way === "full" ? <Hint>{t.draftMoves(monthOnly(info.nextMonth.month))}</Hint> : null}
      </Section>
      <Section title={t.from}>
        <CardBox>
          <View accessibilityRole="radiogroup" accessibilityLabel={t.from}>
            <ChoiceRow title={t.fromAttendance} sub={info.attendanceOn ? t.fromAttendanceSub : t.fromNotStarted} on={unpaidFrom === "attendance"} disabled={locked || !info.attendanceOn} onPress={() => change({ unpaidFrom: "attendance" })} testID="from-attendance" />
            <ChoiceRow last title={t.fromTyped} sub={t.fromTypedSub} on={unpaidFrom === "typed"} disabled={locked} onPress={() => change({ unpaidFrom: "typed" })} testID="from-typed" />
          </View>
        </CardBox>
      </Section>
      {types.length && unpaidFrom === "attendance" ? (
        <CardBox style={styles.more}>
          <Toggle title={t.unused} sub={t.unusedSub} value={Boolean(unusedLeaveTypeId)} disabled={locked} onChange={(on) => change({ unusedLeaveTypeId: on ? types[0]!.id : null })} testID="pay-unused" />
        </CardBox>
      ) : null}
      {unusedLeaveTypeId && types.length > 1 ? <Pills scroll label={t.unusedWhich} disabled={locked} value={unusedLeaveTypeId} onChange={(id) => change({ unusedLeaveTypeId: id })} options={types.map((x) => ({ value: x.id, label: x.name }))} testIDPrefix="unused" /> : null}
    </>
  );
}

const styles = StyleSheet.create({ top: { marginTop: 0 }, note: { marginTop: spacing.sm, padding: spacing.lg, gap: spacing.md, alignItems: "flex-start" }, more: { marginTop: spacing.lg, marginBottom: spacing.md } });
