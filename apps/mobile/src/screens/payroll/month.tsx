import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, matches, useSave, usePull } from "../staff-days/data";
import { Big, CardBox, Face, Hint, Line, MonthBar, Pills, Refusal, Section, Sheet, Strip, monthOnly } from "../staff-days/ui";
import { ChangedList } from "./changed-list";
import { WaitingLines } from "./run-sheets";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, jobLine, paidLine, payable, slipNote, useDocument, usePayScope } from "./data";
import type { PayMonth, PayPerson, PayWaiting, SlipLike } from "./data";
import { ZERO, paise, rupees, sum } from "./logic";
import { FIND_FROM, Find, Foot, MoneyEnd } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { RunMonth } from "./run-month";
import { AddToMonthSheet } from "./sheets";

const t = c.month;

/** Who is paid this month (frame 31). Tap a person to pay them, pay a part, or change the amount. */
export function PayrollMonthScreen() {
  return <PayrollReady title={c.title}>{(info) => <Month info={info} />}</PayrollReady>;
}

/** In full payroll the page is about the draft from its last day on, or while there is nothing else. */
const startMonth = (info: PayReady) => (!info.latestMonth || (info.nextMonth.way === "full" && info.nextMonth.dueOn <= info.today) ? info.nextMonth.month : info.latestMonth);

export const openSlip = (staffId: string, month: string) => router.push({ pathname: "/payroll/slip", params: { staffId, month } });

export function statusOf(slip: SlipLike): { word: string; tone: string } {
  if (slip.held) return { word: c.status.held, tone: colors.tone.neutral.fg };
  if (paise(slip.left) <= ZERO) return paise(slip.net) > ZERO ? { word: c.status.paid, tone: colors.accentDeep } : { word: c.status.none, tone: colors.muted };
  return paise(slip.paid) > ZERO ? { word: c.status.part(rupees(slip.left)), tone: colors.tone.caution.fg } : { word: c.status.toPay, tone: colors.tone.caution.fg };
}

function Month({ info }: { info: PayReady }) {
  const { scope, can, isLocked } = usePayScope();
  const params = useLocalSearchParams<{ month?: string }>();
  const [month, setMonth] = useState(params.month ?? startMonth(info));
  const [show, setShow] = useState<"all" | "toPay" | "paid">("all");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<PayWaiting | null>(null);
  const [askAdd, setAskAdd] = useState(false);
  const page = trpc.payroll.month.useQuery({ ...scope, month });
  const pull = usePull(page.refetch);
  const slipsDoc = trpc.payroll.print.slips.useMutation();
  const doc = useDocument();
  const data = page.data;
  const people = byId(data?.people ?? []);
  const slips = data?.slips ?? [];
  const toPay = slips.filter((s) => payable(s));
  const paid = slips.filter((s) => paise(s.left) <= ZERO);
  const inShow = show === "toPay" ? slips.filter((s) => paise(s.left) > ZERO) : show === "paid" ? paid : slips;
  const long = slips.length > FIND_FROM;
  const shown = long && query.trim() ? inShow.filter((s) => matches(people.get(s.staffId) ?? { name: "", designation: null }, query)) : inShow;
  const left = sum(slips.map((s) => s.left));
  // Each month keeps the way it was run, so going back through them can change the page.
  if (data?.way === "full") return <RunMonth key={month} info={info} data={data} onMonth={setMonth} pull={pull} />;

  const footer = !data ? undefined : !data.added ? (
    can.manage && data.month === info.nextMonth.month && data.slips.length ? (
      <Foot label={t.expected} amount={rupees(sum(slips.map((s) => s.net)))}>
        <Big title={t.addNow} tone="plain" onPress={() => setAskAdd(true)} testID="add-now" />
      </Foot>
    ) : undefined
  ) : toPay.length ? (
    <Foot label={t.still} amount={rupees(left)}>
      {can.pay ? <Big title={paid.length ? t.markOther(toPay.length) : t.markRest(toPay.length)} onPress={() => router.push({ pathname: "/payroll/pay", params: { month } })} testID="pay-many" /> : null}
    </Foot>
  ) : undefined;

  return (
    <ScreenFrame
      title={monthOnly(month)}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      action={
        data?.added && slips.length
          ? { label: t.share, icon: "share", iconOnly: true, onPress: () => void doc.run("share", () => slipsDoc.mutateAsync({ ...scope, slipIds: slips.map((s) => s.id) }), `${t.share}, ${monthOnly(month)}`), testID: "share-slips" }
          : undefined
      }
      footer={footer}
      {...pull}
    >
      <MonthBar month={month} min={info.settings.firstMonth} max={info.nextMonth.month} onChange={setMonth} />
      <Refusal text={doc.error} />
      {!data ? (
        page.error ? (
          <ErrorCard cause={page.error} onRetry={() => void page.refetch()} style={styles.gap} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={42} />
            <Skeleton height={460} />
          </View>
        )
      ) : (
        <>
          {data.added ? (
            slips.length ? (
              <View style={styles.gap}>
                <Pills
                  scroll
                  value={show}
                  onChange={setShow}
                  options={[
                    { value: "all", label: t.all(slips.length) },
                    { value: "toPay", label: t.toPay(slips.length - paid.length) },
                    { value: "paid", label: t.paid(paid.length) },
                  ]}
                  testIDPrefix="show"
                />
              </View>
            ) : null
          ) : (
            <Strip tone="neutral" icon="clock" text={t.soon(dayShort(data.dueOn))} />
          )}
          {data.added ? <ChangedList data={data} /> : null}
          {data.next?.lines.length ? <WaitingLines next={data.next} people={people} isLocked={isLocked} /> : null}
          {data.waiting.length && show !== "paid" ? (
            <Section title={c.home.notAdded} right={String(data.waiting.length)}>
              <WaitingList data={data} canManage={can.manage} isLocked={isLocked} onAdd={setAdding} />
            </Section>
          ) : null}
          {long ? (
            <Find value={query} onChange={setQuery} testID="find-person" />
          ) : null}
          {shown.length ? (
            <CardBox style={data.waiting.length && !long ? styles.below : styles.gap}>
              {shown.map((s, i) => {
                const person = people.get(s.staffId);
                const usual = data.usual.find((u) => u.staffId === s.staffId);
                const status = statusOf(s);
                const note = slipNote(s, person, usual);
                const paidOn = paise(s.left) <= ZERO ? paidLine(data.payments, s.id) : null;
                const different = usual?.net && paise(usual.net) !== paise(s.net) && s.changeReason ? t.usually(rupees(usual.net)) : null;
                return (
                  <Line
                    key={s.id}
                    last={i === shown.length - 1}
                    leading={<Face name={person?.name ?? "?"} group={person ? groupOf(person) : "office"} />}
                    title={person?.name ?? ""}
                    sub={paidOn ?? ([note, different].filter(Boolean).join(", ") || (person ? jobLine(person) : null))}
                    right={<MoneyEnd amount={rupees(s.net)} word={data.added ? status.word : t.expected} tone={data.added ? status.tone : colors.muted} />}
                    onPress={data.added ? () => openSlip(s.staffId, s.month) : undefined}
                    testID={`slip-${person?.employeeCode}`}
                  />
                );
              })}
            </CardBox>
          ) : inShow.length ? (
            <Hint>{c.salaries.noMatch}</Hint>
          ) : slips.length ? (
            <EmptyState icon="checkCircle" title={show === "toPay" ? c.pay.nothing : t.nobody} style={styles.gap} />
          ) : data.waiting.length ? null : (
            <EmptyState icon="wallet" title={t.empty} message={t.emptySub} style={styles.gap} />
          )}
          {data.added && slips.length ? <Hint>{data.isLatest ? t.foot : t.old}</Hint> : null}
        </>
      )}
      {adding && data ? <AddToMonthSheet waiting={adding} person={people.get(adding.staffId)!} month={month} onClose={() => setAdding(null)} /> : null}
      {askAdd && data ? <AddNowSheet month={month} dueOn={data.dueOn} onClose={() => setAskAdd(false)} /> : null}
    </ScreenFrame>
  );
}

/** People a month can't add by itself (T6, T7). Each row opens the one thing that is missing. */
export function WaitingList({ data, canManage, isLocked, onAdd }: { data: Pick<PayMonth, "waiting" | "people"> & { added?: boolean; month: string }; canManage: boolean; isLocked: (p: PayPerson | undefined) => boolean; onAdd: (w: PayWaiting) => void }) {
  const people = byId(data.people);
  return (
    <CardBox>
      {data.waiting.map((w, i) => {
        const person = people.get(w.staffId);
        if (!person) return null;
        const soon = data.added === false;
        const open = !canManage || isLocked(person) ? undefined : w.reason === "no_salary" ? () => router.push({ pathname: "/payroll/salary-form", params: { staffId: w.staffId } }) : soon || w.reason === "mismatch" ? undefined : () => onAdd(w);
        return (
          <Line
            key={w.staffId}
            last={i === data.waiting.length - 1}
            leading={<Face name={person.name} group={groupOf(person)} />}
            title={person.name}
            sub={w.reason === "ready" ? t.waiting.ready(rupees(w.net ?? "0")) : soon && w.reason === "needs_days" ? t.waiting.needs_days_soon : soon && w.reason === "suspended" ? t.waiting.suspended_soon : t.waiting[w.reason]}
            subTone={open ? colors.tone.caution.fg : undefined}
            onPress={open}
            testID={`waiting-${person.employeeCode}`}
          />
        );
      })}
    </CardBox>
  );
}

function AddNowSheet({ month, dueOn, onClose }: { month: string; dueOn: string; onClose: () => void }) {
  const { scope } = usePayScope();
  const add = trpc.payroll.addMonth.useMutation();
  const { pending, error, save } = useSave(onClose);
  return (
    <Sheet
      title={t.addNowTitle(monthOnly(month))}
      onClose={onClose}
      locked={pending}
      footer={
        <>
          <Big title={t.addNow} loading={pending} onPress={() => void save(() => add.mutateAsync({ ...scope, month }))} testID="add-now-go" />
          <Big title={c.cancel} tone="plain" disabled={pending} onPress={onClose} />
        </>
      }
    >
      <Hint>{t.addNowSub(dayShort(dueOn))}</Hint>
      <Refusal text={error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  gap: { marginTop: spacing.md },
  below: { marginTop: spacing.lg },
  loading: { gap: spacing.md, marginTop: spacing.md },
});
