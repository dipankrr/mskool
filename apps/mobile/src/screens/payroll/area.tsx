import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { Skeleton } from "../../components/skeleton";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort } from "../staff-days/data";
import { CardBox, GROUP_HUE, Line, Section, Tile, monthOnly } from "../staff-days/ui";
import { areaCopy as a } from "./area-copy";
import { payrollCopy as c } from "./copy";
import { byId, sameNames, underName, usePayInfo, usePayScope } from "./data";
import type { PayDraft, PayPerson, PayWaiting, PayrollHome } from "./data";
import { ZERO, paise, rupees, sum, wire } from "./logic";
import { WaitingList } from "./month";
import { AmountGo, MoneyEnd, Amount } from "./parts";
import type { SumRow } from "./parts";
import { useCatchUp } from "./ready";
import type { PayReady } from "./ready";
import { draftTotals } from "./run-logic";
import { FixList, Steps } from "./run-parts";
import { AddToMonthSheet } from "./sheets";

const t = c.home;

/** Payroll's part of More (frame 30): this month's one job, what is open, and the doors. */
export function PayrollArea() {
  const { scope, can } = usePayScope();
  const info = usePayInfo();
  useCatchUp(info.data);
  const started = Boolean(info.data?.settings);
  const home = trpc.payroll.home.useQuery(scope, { enabled: started, staleTime: 30_000 });
  const data = info.data;

  if (info.error && !data) return <ErrorCard cause={info.error} onRetry={() => void info.refetch()} />;
  if (data && !started)
    return can.manage ? (
      <Amount label={c.title} value={t.start} sub={t.startSub} testID="payroll-start">
        <AmountGo title={t.startGo} icon="wallet" onPress={() => router.push("/payroll")} testID="payroll-start-go" />
      </Amount>
    ) : (
      <EmptyState icon="wallet" title={t.startAsk} message={t.startAskSub} />
    );
  if (home.error && !home.data) return <ErrorCard cause={home.error} onRetry={() => void home.refetch()} />;
  if (!data?.settings || !data.nextMonth || !home.data)
    return (
      <View style={styles.loading}>
        <Skeleton height={190} />
        <Skeleton height={260} />
      </View>
    );
  return <Home info={{ ...data, settings: data.settings, nextMonth: data.nextMonth }} home={home.data} />;
}

function Home({ info, home }: { info: PayReady; home: PayrollHome }) {
  const { can, isLocked } = usePayScope();
  const [adding, setAdding] = useState<PayWaiting | null>(null);
  const latest = home.latest;
  // The page is about the draft from its last day on. Before that it is one quiet row below.
  const draft = home.draft && (home.draft.open || !latest) ? home.draft : null;
  const people = byId(home.people);
  const person = adding ? byId(home.people).get(adding.staffId) : undefined;
  const due = sum(home.dues.map((d) => d.left));
  const duePeople = new Set(home.dues.map((d) => d.staffId)).size;
  // Said once: with the amount while something is owed, else as a door in the list below.
  const dueRows: SumRow[] = due > ZERO ? [{ key: "due", label: a.earlier(duePeople), value: rupees(due), tone: "due", onPress: () => router.push("/payroll/due"), testID: "open-due" }] : [];
  const twins = sameNames(home.leavers.flatMap((l): PayPerson | never[] => people.get(l.staffId) ?? []));
  return (
    <>
      {draft ? (
        <>
          <DraftHero draft={draft} first={!latest} canPay={can.pay} dueRows={dueRows} />
          {draft.open || latest ? <FixList draft={draft} people={people} /> : null}
        </>
      ) : (
        <MonthHero info={info} latest={latest} canPay={can.pay} dueRows={dueRows} />
      )}
      {!draft && latest?.waiting.length ? (
        <Section title={t.notAdded} right={String(latest.waiting.length)}>
          <WaitingList data={{ month: latest.month, people: home.people, waiting: latest.waiting }} canManage={can.manage} isLocked={isLocked} onAdd={setAdding} />
        </Section>
      ) : null}
      {home.leavers.length ? (
        <Section title={t.leavers}>
          <CardBox>
            {home.leavers.map((l, i) => {
              const p = people.get(l.staffId);
              return (
                <Line
                  key={l.staffId}
                  last={i === home.leavers.length - 1}
                  leading={<Tile icon="leave" hue={colors.tone.neutral} />}
                  title={p?.name ?? ""}
                  sub={p ? underName(p, twins.has(p.staffId)) : null}
                  right={<MoneyEnd amount={rupees(paise(l.toPay) < ZERO ? -paise(l.toPay) : paise(l.toPay))} word={paise(l.toPay) < ZERO ? t.leaverOwes : t.leaverDue} />}
                  onPress={() => router.push({ pathname: "/payroll/settlement", params: { staffId: l.staffId } })}
                  testID={`leaver-${p?.employeeCode}`}
                />
              );
            })}
          </CardBox>
        </Section>
      ) : null}
      <Section title={t.open}>
        <CardBox>
          {home.draft && !draft ? (
            <Line leading={<Tile icon="edit" hue={colors.tone.caution} />} title={c.run.soFar(monthOnly(home.draft.month))} sub={c.run.soFarSub} right={<MoneyEnd amount={rupees(home.draft.net)} />} onPress={() => openMonth(home.draft!.month)} testID="open-draft" />
          ) : null}
          {due > ZERO ? null : <Line leading={<Tile icon="clock" hue={colors.tone.neutral} />} title={t.due} sub={t.dueNone} onPress={() => router.push("/payroll/due")} testID="open-due" />}
          <Line leading={<Tile icon="wallet" hue={colors.area.trust} />} title={t.salaries} sub={t.salariesSub} onPress={() => router.push("/payroll/salaries")} testID="open-salaries" />
          <Line leading={<Tile icon="calendar" hue={colors.tone.positive} />} title={t.year} sub={t.yearSub} onPress={() => router.push("/payroll/year")} testID="open-year" />
          <Line leading={<Tile icon="document" hue={GROUP_HUE.teaching} />} title={t.ledger} sub={t.ledgerSub} onPress={() => router.push("/payroll/ledger")} testID="open-ledger" />
          <Line last={!can.manage} leading={<Tile icon="fees" hue={GROUP_HUE.office} />} title={t.advances} sub={home.advancesPeople ? t.advancesOwed(rupees(home.advancesOwed), home.advancesPeople) : t.advancesNone} onPress={() => router.push("/payroll/advances")} testID="open-advances" />
          {can.manage ? <Line last leading={<Tile icon="settings" hue={colors.tone.neutral} />} title={t.settings} onPress={() => router.push("/payroll/settings")} testID="open-pay-settings" /> : null}
        </CardBox>
      </Section>
      {adding && person && latest ? <AddToMonthSheet waiting={adding} person={person} month={latest.month} onClose={() => setAdding(null)} /> : null}
    </>
  );
}

const openMonth = (month: string) => router.push({ pathname: "/payroll", params: { month } });

/** The month as a draft: what it comes to, and the step it is on (frame 30). */
function DraftHero({ draft, first, canPay, dueRows }: { draft: PayDraft; first: boolean; canPay: boolean; dueRows: readonly SumRow[] }) {
  const month = monthOnly(draft.month);
  const totals = draftTotals(draft);
  const held = draft.people.filter((p) => p.heldReason).length;
  const ready = draft.open && draft.toFix === 0;
  return (
    <>
      <Amount
        label={draft.open ? a.draft(month) : a.draftSoFar(month)}
        value={rupees(totals.net)}
        sub={first && !draft.open ? c.run.startSub : a.draftSub(totals.people, held)}
        rows={[
          { key: "earned", value: rupees(totals.gross), label: c.run.earned },
          { key: "off", value: rupees(totals.cuts), label: c.run.off },
          ...dueRows,
        ]}
        testID="payroll-month"
      >
        <AmountGo title={ready && canPay ? c.run.ready(month) : draft.open ? c.run.open(month) : c.run.seeDraft} icon={ready ? "check" : "wallet"} onPress={() => openMonth(draft.month)} testID="payroll-open" />
      </Amount>
      <Steps at={ready ? 1 : 0} />
    </>
  );
}

function MonthHero({ info, latest, canPay, dueRows }: { info: PayReady; latest: PayrollHome["latest"]; canPay: boolean; dueRows: readonly SumRow[] }) {
  const open = () => router.push("/payroll");
  if (!latest)
    return (
      <Amount label={c.title} value={monthOnly(info.nextMonth.month)} sub={info.nextMonth.way === "full" ? c.run.startSub : t.soon(dayShort(info.nextMonth.dueOn))} rows={dueRows} testID="payroll-month">
        <AmountGo title={t.see} icon="wallet" onPress={open} testID="payroll-open" />
      </Amount>
    );
  const net = paise(latest.net);
  const paid = paise(latest.paid);
  const left = net - paid;
  const full = latest.way === "full";
  const month = monthOnly(latest.month);
  const steps = full ? <Steps at={left <= ZERO && !latest.held && !latest.leftOut ? 3 : 2} /> : null;
  const done = latest.people > 0 && left <= ZERO;
  // A school that only tracks: when the next month comes, said until the first payment.
  const adds = !full && paid === ZERO ? { month: monthOnly(info.nextMonth.month), day: dayShort(`${info.nextMonth.month}-${String(info.settings.dueDay).padStart(2, "0")}`) } : null;
  return (
    <>
      {done ? (
        <Amount tone="done" label={month} value={t.allPaid} sub={[t.allPaidSub(rupees(net), latest.people), latest.held ? a.paid(0, 0, latest.held) : null].filter(Boolean).join(" · ")} rows={dueRows} testID="payroll-month">
          <AmountGo title={t.see} icon="wallet" onPress={open} testID="payroll-open" />
        </Amount>
      ) : (
        <Amount
          label={a.left(month)}
          value={rupees(wire(left))}
          sub={a.paid(latest.paidPeople, latest.people, latest.held, adds)}
          strip={{ done: latest.paidPeople, of: latest.people }}
          share={net > ZERO ? Number((paid * 100n) / net) / 100 : null}
          rows={[
            ...(paid > ZERO
              ? [
                  { key: "paid", label: a.paidSoFar, value: rupees(wire(paid)) },
                  { key: "all", label: a.inAll, value: rupees(wire(net)) },
                ]
              : []),
            ...dueRows,
          ]}
          testID="payroll-month"
        >
          <AmountGo title={canPay ? t.markPaid : t.see} icon="check" onPress={open} testID="payroll-open" />
        </Amount>
      )}
      {steps}
    </>
  );
}

const styles = StyleSheet.create({ loading: { gap: spacing.md } });
