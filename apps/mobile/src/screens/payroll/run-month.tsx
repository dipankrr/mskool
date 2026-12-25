import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ScreenFrame } from "../../components/screen-frame";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort } from "../staff-days/data";
import { Big, CardBox, Face, Hint, Line, MonthBar, Pills, Refusal, Section, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { ChangedList } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, groupOf, paidLine, payable, slipTarget, useDocument, usePayScope } from "./data";
import type { PayDraft, PayMonth, SlipLike } from "./data";
import { ZERO, paise, rupees } from "./logic";
import { Foot, MoneyEnd, MoneyHero } from "./parts";
import type { PayReady } from "./ready";
import { counts, needsFix, runRows, totalsOf } from "./run-logic";
import { FixList, StateTag, Steps, openPerson } from "./run-parts";
import { FinaliseSheet, WaitingLines, WrongSheet } from "./run-sheets";
import { whyOf } from "./run-words";
import { PaySheet } from "./sheets";

const t = c.run;
type Row = ReturnType<typeof runRows>[number];
type Pull = { refreshing: boolean; onRefresh: () => void };

/** A month of full payroll (ADR-091): a draft to check by exception, then who is paid. */
export function RunMonth({ info, data, onMonth, pull }: { info: PayReady; data: PayMonth; onMonth: (month: string) => void; pull: Pull }) {
  const rows = useMemo(() => runRows(data), [data]);
  const bar = <MonthBar month={data.month} min={info.settings.firstMonth} max={info.nextMonth.month} onChange={onMonth} />;
  return data.added ? <Final info={info} data={data} rows={rows} bar={bar} pull={pull} /> : <Draft data={data} rows={rows} bar={bar} pull={pull} />;
}

/** The button that makes it final, or the one thing in its way. */
function FinaliseBig({ draft, onPress }: { draft: PayDraft; onPress: () => void }) {
  const { can } = usePayScope();
  if (!can.pay) return <Hint>{t.someoneElse}</Hint>;
  const stop = !draft.open ? t.from(dayShort(draft.opensOn)) : draft.toFix ? t.fixFirst(draft.toFix) : null;
  return <Big title={stop ?? t.finalise(monthOnly(draft.month))} icon={stop ? undefined : "lock"} disabled={Boolean(stop) || draft.ready === 0} onPress={onPress} testID="finalise" />;
}

function Draft({ data, rows, bar, pull }: { data: PayMonth; rows: readonly Row[]; bar: React.ReactNode; pull: Pull }) {
  const [show, setShow] = useState<"all" | "fix" | "full" | "held">("all");
  const [asking, setAsking] = useState(false);
  const { draft } = data;
  const people = byId(data.people);
  const raised = new Map(data.usual.map((u) => [u.staffId, u.raisedOn]));
  const inShow = { all: rows, fix: rows.filter((r) => needsFix(r.state)), full: rows.filter((r) => r.state === "ready"), held: rows.filter((r) => r.held !== null) };
  // A chip can empty under you: the last thing fixed, the last hold removed.
  const now = inShow[show].length ? show : "all";
  const shown = inShow[now];
  const totals = totalsOf(rows.filter((r) => counts(r, false)));

  return (
    <ScreenFrame
      title={monthOnly(data.month)}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      {...pull}
      footer={
        draft && rows.length ? (
          <Foot label={t.total(totals.people)} amount={rupees(totals.net)}>
            <FinaliseBig draft={draft} onPress={() => setAsking(true)} />
          </Foot>
        ) : undefined
      }
    >
      {bar}
      {!draft || !rows.length ? (
        <EmptyState icon="wallet" title={c.month.empty} message={c.month.emptySub} style={styles.gap} />
      ) : (
        <>
          <View style={styles.gap}>
            <Pills
              scroll
              value={now}
              onChange={setShow}
              options={[
                { value: "all", label: t.all(rows.length) },
                ...(inShow.fix.length ? [{ value: "fix" as const, label: t.toFix(inShow.fix.length) }] : []),
                ...(inShow.full.length ? [{ value: "full" as const, label: t.fullMonth(inShow.full.length) }] : []),
                ...(inShow.held.length ? [{ value: "held" as const, label: t.onHold(inShow.held.length) }] : []),
              ]}
              testIDPrefix="show"
            />
          </View>
          {now === "all" || now === "fix" ? <FixList draft={draft} people={people} daysOnly /> : null}
          {now === "all" || now === "fix" ? <ChangedList data={data} /> : null}
          {draft.unpaidFrom === "typed" ? <Strip tone="neutral" icon="info" text={t.typed} /> : null}
          <Section title={t.people} style={draft.unmarked.length ? undefined : styles.first}>
            <CardBox>
              {shown.map((r, i) => {
                const stuck = r.draft?.problem && r.held === null;
                return (
                  <Line
                    key={r.staffId}
                    last={i === shown.length - 1}
                    leading={<Face name={r.person.name} group={groupOf(r.person)} />}
                    title={r.person.name}
                    sub={whyOf(r, raised.get(r.staffId))}
                    subTone={stuck ? colors.tone.caution.fg : undefined}
                    right={stuck ? <StateTag state={r.state} /> : r.held !== null ? <MoneyEnd amount={r.slip ? rupees(r.slip.net) : "—"} amountTone={colors.muted} word={c.status.held} /> : <MoneyEnd amount={rupees(r.slip?.net ?? "0")} />}
                    onPress={() => openPerson(r.staffId, data.month)}
                    testID={`person-${r.person.employeeCode}`}
                  />
                );
              })}
            </CardBox>
          </Section>
        </>
      )}
      {asking && draft ? <FinaliseSheet draft={draft} people={people} onClose={() => setAsking(false)} /> : null}
    </ScreenFrame>
  );
}

/** Finalised: what is left comes first, and paid plus still to pay is always the month's total (frame 40). */
function Final({ info, data, rows, bar, pull }: { info: PayReady; data: PayMonth; rows: readonly Row[]; bar: React.ReactNode; pull: Pull }) {
  const { scope, can, isLocked } = usePayScope();
  const print = trpc.payroll.print.slips.useMutation();
  const doc = useDocument();
  const [wrong, setWrong] = useState(false);
  const [paying, setPaying] = useState<Row | null>(null);
  const people = byId(data.people);
  const totals = totalsOf(rows.filter((r) => counts(r, true)));
  const left = totals.net - totals.paid;
  const isPaid = (r: Row) => r.state === "slip" && r.slip !== null && paise(r.slip.left) <= ZERO;
  const open = rows.filter((r) => !isPaid(r));
  const paid = rows.filter(isPaid);
  const toPay = data.slips.filter(payable);
  const month = monthOnly(data.month);
  const done = left === ZERO && !open.length;
  const target = paying?.slip?.id ? slipTarget({ ...paying.slip, id: paying.slip.id }, paying.person.name) : null;

  return (
    <ScreenFrame
      title={month}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      action={data.slips.length ? { label: c.month.share, icon: "share", iconOnly: true, onPress: () => void doc.run("share", () => print.mutateAsync({ ...scope, slipIds: data.slips.map((s) => s.id) }), `${c.month.share}, ${month}`), testID: "share-slips" } : undefined}
      overflowAction={(can.manage && data.next) || (can.pay && data.reopen === "yes") ? { label: t.more, icon: "moreVertical", iconOnly: true, onPress: () => setWrong(true), testID: "month-wrong" } : undefined}
      {...pull}
      footer={
        toPay.length && can.pay ? (
          <Foot label={c.month.still} amount={rupees(left)}>
            <Big title={paid.length ? c.month.markOther(toPay.length) : c.month.markRest(toPay.length)} onPress={() => router.push({ pathname: "/payroll/pay", params: { month: data.month } })} testID="pay-many" />
          </Foot>
        ) : undefined
      }
    >
      {bar}
      <Refusal text={doc.error} />
      <View style={styles.gap}>
        <MoneyHero
          look={done ? "done" : "pay"}
          kicker={data.addedOn ? `${t.steps.finalised} · ${dayShort(data.addedOn)}` : t.final(month)}
          value={rupees(totals.paid > ZERO ? totals.paid : left)}
          sub={totals.paid > ZERO ? (done ? c.home.allPaidSub(rupees(totals.net), totals.people) : t.ofTotal(rupees(totals.net))) : t.toPay(totals.people, rows.filter((r) => r.held !== null).length)}
          bar={totals.paid > ZERO && !done ? Number((totals.paid * 1000n) / totals.net) / 1000 : null}
          figures={[
            { key: "earned", value: rupees(totals.gross), label: t.earned },
            { key: "off", value: rupees(totals.cuts), label: t.off },
          ]}
          testID="month-hero"
        />
      </View>
      <Steps at={done ? 3 : 2} />
      <ChangedList data={data} />
      {data.next?.lines.length ? <WaitingLines next={data.next} people={people} isLocked={isLocked} /> : null}
      {open.length ? (
        <Section title={t.stillOpen} right={c.people(open.length)}>
          <CardBox>
            {open.map((r, i) => {
              const slip = r.slip as SlipLike | null;
              const canPay = r.state === "slip" && can.pay;
              return (
                <Line
                  key={r.staffId}
                  last={i === open.length - 1}
                  leading={<Face name={r.person.name} group={groupOf(r.person)} />}
                  title={r.person.name}
                  sub={r.state === "slip" && slip ? c.status.still(rupees(slip.left)) : whyOf(r)}
                  right={canPay ? <SmallButton tone="good" title={c.due.payOne} onPress={() => setPaying(r)} accessibilityLabel={`${c.due.payOne} ${r.person.name}`} testID={`pay-${r.person.employeeCode}`} /> : r.state === "slip" && slip ? <MoneyEnd amount={rupees(slip.left)} /> : undefined}
                  onPress={() => openPerson(r.staffId, data.month)}
                  testID={`person-${r.person.employeeCode}`}
                />
              );
            })}
          </CardBox>
        </Section>
      ) : null}
      {paid.length ? (
        <Section title={t.paidInFull} right={c.people(paid.length)}>
          <CardBox>
            {paid.map((r, i) => (
              <Line
                key={r.staffId}
                last={i === paid.length - 1}
                leading={<Face name={r.person.name} group={groupOf(r.person)} />}
                title={r.person.name}
                sub={(r.slip?.id && paidLine(data.payments, r.slip.id)) || whyOf(r)}
                right={<MoneyEnd amount={rupees(r.slip!.net)} />}
                onPress={() => openPerson(r.staffId, data.month)}
                testID={`person-${r.person.employeeCode}`}
              />
            ))}
          </CardBox>
        </Section>
      ) : null}
      {data.isLatest ? open.length ? <Hint>{t.foot(monthOnly(info.nextMonth.month), dayShort(info.nextMonth.dueOn))}</Hint> : null : <Hint>{c.month.old}</Hint>}
      {wrong ? <WrongSheet data={data} isLocked={isLocked} onClose={() => setWrong(false)} /> : null}
      {paying && target ? <PaySheet person={paying.person} targets={[target]} today={info.today} onClose={() => setPaying(null)} /> : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({ gap: { marginTop: spacing.md }, first: { marginTop: spacing.lg } });
