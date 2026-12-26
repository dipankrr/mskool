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
import { Big, CardBox, Hint, MonthBar, Refusal, Section, Sheet, Strip, monthOnly } from "../staff-days/ui";
import { ChangedList } from "./changed-list";
import { WaitingLines } from "./run-sheets";
import { payrollCopy as c } from "./copy";
import { byId, paidLine, payable, sameNames, slipNote, slipTarget, useDocument, usePayScope } from "./data";
import type { PayMonth, PayPerson, PaySlip, PayWaiting, SlipLike } from "./data";
import { ZERO, paise, rupees, sum } from "./logic";
import { monthCopy as m } from "./month-copy";
import { FIND_FROM, Find, Foot, MoneyEnd } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { RunMonth } from "./run-month";
import { PayingTop, PersonLine, ToPayLine } from "./run-parts";
import { notes, whoNotes } from "./run-words";
import { AddToMonthSheet, PaySheet } from "./sheets";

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
  const [paying, setPaying] = useState<PaySlip | null>(null);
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
  const long = slips.length > FIND_FROM;
  const twins = sameNames(data?.people ?? []);
  const found = long ? slips.filter((s) => matches(people.get(s.staffId) ?? { name: "", designation: null }, query)) : slips;
  const isPaid = (s: PaySlip) => !s.held && paise(s.left) <= ZERO;
  const paid = slips.filter(isPaid);
  // Each month keeps the way it was run, so going back through them can change the page.
  if (data?.way === "full") return <RunMonth key={month} info={info} data={data} onMonth={setMonth} pull={pull} />;

  const footer = !data ? undefined : !data.added ? (
    can.manage && data.month === info.nextMonth.month && data.slips.length ? (
      <Foot label={t.expected} amount={rupees(sum(slips.map((s) => s.net)))}>
        <Big title={t.addNow} tone="plain" onPress={() => setAskAdd(true)} testID="add-now" />
      </Foot>
    ) : undefined
  ) : toPay.length && can.pay ? (
    <Big title={m.payAll(toPay.length)} onPress={() => router.push({ pathname: "/payroll/pay", params: { month } })} testID="pay-many" />
  ) : undefined;

  /** Why it isn't the usual amount, and what that would have been. */
  const why = (s: PaySlip) => {
    const usual = data?.usual.find((u) => u.staffId === s.staffId);
    const different = usual?.net && paise(usual.net) !== paise(s.net) && s.changeReason ? t.usually(rupees(usual.net)) : null;
    return [slipNote(s, people.get(s.staffId), usual), different].filter(Boolean).join(", ") || null;
  };
  const group = (title: string, list: readonly PaySlip[], row: (s: PaySlip, person: PayPerson, last: boolean) => React.ReactNode) =>
    list.length ? (
      <Section title={title} right={String(list.length)}>
        <CardBox>
          {list.map((s, i) => {
            const person = people.get(s.staffId);
            return person ? row(s, person, i === list.length - 1) : null;
          })}
        </CardBox>
      </Section>
    ) : null;
  const plain = (s: PaySlip, person: PayPerson, last: boolean) => {
    const status = statusOf(s);
    const done = isPaid(s) ? paidLine(data?.payments ?? [], s.id) : null;
    return (
      <PersonLine
        key={s.id}
        last={last}
        person={person}
        under={notes([s.held ? s.heldReason : null, done ?? why(s), ...whoNotes(person, twins.has(s.staffId))])}
        right={<MoneyEnd amount={rupees(s.net)} word={!data?.added ? t.expected : s.held || (isPaid(s) && paise(s.net) > ZERO) ? null : status.word} tone={data?.added ? status.tone : colors.muted} />}
        onPress={data?.added ? () => openSlip(s.staffId, s.month) : undefined}
        testID={`slip-${person.employeeCode}`}
      />
    );
  };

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
      footerVariant={data?.added ? "floating" : "bar"}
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
              <PayingTop data={data} net={sum(slips.map((s) => s.net))} paid={sum(slips.map((s) => s.paid))} done={paid.length} of={slips.length} finished={paid.length === slips.length} out={slips.some((s) => s.held) ? [{ key: "held", label: c.status.held, value: c.people(slips.filter((s) => s.held).length) }] : []} />
            ) : null
          ) : (
            <Strip tone="neutral" icon="clock" text={t.soon(dayShort(data.dueOn))} />
          )}
          {data.waiting.length ? (
            <Section title={c.home.notAdded} right={String(data.waiting.length)}>
              <WaitingList data={data} canManage={can.manage} isLocked={isLocked} onAdd={setAdding} />
            </Section>
          ) : null}
          {long ? (
            <Find value={query} onChange={setQuery} testID="find-person" />
          ) : null}
          {data.added ? (
            <>
              {group(c.status.toPay, found.filter(payable), (s, person, last) => (
                <ToPayLine key={s.id} last={last} person={person} slip={s} extra={why(s)} twin={twins.has(s.staffId)} onPay={can.pay ? () => setPaying(s) : undefined} onPress={() => openSlip(s.staffId, s.month)} />
              ))}
              {group(c.status.paid, found.filter(isPaid), plain)}
              {group(c.status.held, found.filter((s) => s.held), plain)}
            </>
          ) : (
            group(t.expected, found, plain)
          )}
          {slips.length ? (
            found.length ? null : <Hint>{c.salaries.noMatch}</Hint>
          ) : data.waiting.length ? null : (
            <EmptyState icon="wallet" title={t.empty} message={t.emptySub} style={styles.gap} />
          )}
          {data.next?.lines.length ? <WaitingLines next={data.next} people={people} isLocked={isLocked} /> : null}
          {data.added ? <ChangedList data={data} /> : null}
          {data.added && slips.length ? <Hint>{data.isLatest ? t.foot : t.old}</Hint> : null}
        </>
      )}
      {adding && data ? <AddToMonthSheet waiting={adding} person={people.get(adding.staffId)!} month={month} onClose={() => setAdding(null)} /> : null}
      {paying && people.get(paying.staffId) ? <PaySheet person={people.get(paying.staffId)!} targets={[slipTarget(paying, people.get(paying.staffId)!.name)]} today={info.today} onClose={() => setPaying(null)} /> : null}
      {askAdd && data ? <AddNowSheet month={month} dueOn={data.dueOn} onClose={() => setAskAdd(false)} /> : null}
    </ScreenFrame>
  );
}

/** People a month can't add by itself (T6, T7). Each row opens the one thing that is missing. */
export function WaitingList({ data, canManage, isLocked, onAdd }: { data: Pick<PayMonth, "waiting" | "people"> & { added?: boolean; month: string }; canManage: boolean; isLocked: (p: PayPerson | undefined) => boolean; onAdd: (w: PayWaiting) => void }) {
  const people = byId(data.people);
  const twins = sameNames(data.people);
  return (
    <CardBox>
      {data.waiting.map((w, i) => {
        const person = people.get(w.staffId);
        if (!person) return null;
        const soon = data.added === false;
        const open = !canManage || isLocked(person) ? undefined : w.reason === "no_salary" ? () => router.push({ pathname: "/payroll/salary-form", params: { staffId: w.staffId } }) : soon || w.reason === "mismatch" ? undefined : () => onAdd(w);
        return (
          <PersonLine
            key={w.staffId}
            last={i === data.waiting.length - 1}
            person={person}
            under={notes([w.reason === "ready" ? t.waiting.ready(rupees(w.net ?? "0")) : soon && w.reason === "needs_days" ? t.waiting.needs_days_soon : soon && w.reason === "suspended" ? t.waiting.suspended_soon : t.waiting[w.reason], twins.has(w.staffId) && person.employeeCode])}
            tone={open ? colors.tone.caution.fg : undefined}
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
  gap: { marginTop: spacing.md },
  loading: { gap: spacing.md, marginTop: spacing.md },
});
