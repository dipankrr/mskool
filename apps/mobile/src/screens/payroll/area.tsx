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
import { payrollCopy as c } from "./copy";
import { byId, usePayInfo, usePayScope } from "./data";
import type { PayDraft, PayWaiting, PayrollHome } from "./data";
import { ZERO, paise, rupees, sum, wire } from "./logic";
import { WaitingList } from "./month";
import { HeroGo, MoneyEnd, MoneyHero } from "./parts";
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
      <MoneyHero kicker={c.title} value={t.start} sub={t.startSub} testID="payroll-start">
        <HeroGo title={t.startGo} icon="wallet" onPress={() => router.push("/payroll")} testID="payroll-start-go" />
      </MoneyHero>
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
  return (
    <>
      {draft ? (
        <>
          <DraftHero draft={draft} first={!latest} canPay={can.pay} />
          {draft.open || latest ? <FixList draft={draft} people={people} /> : null}
        </>
      ) : (
        <MonthHero info={info} latest={latest} canPay={can.pay} />
      )}
      {!draft && latest?.waiting.length ? (
        <Section title={t.notAdded} right={String(latest.waiting.length)}>
          <WaitingList data={{ month: latest.month, people: home.people, waiting: latest.waiting }} canManage={can.manage} isLocked={isLocked} onAdd={setAdding} />
        </Section>
      ) : null}
      <Section title={t.earlier}>
        <CardBox>
          <Line last leading={<Tile icon="clock" hue={due > ZERO ? colors.tone.caution : colors.tone.neutral} />} title={t.due} sub={due > ZERO ? c.people(duePeople) : t.dueNone} right={due > ZERO ? <MoneyEnd amount={rupees(due)} amountTone={colors.tone.caution.fg} /> : undefined} onPress={() => router.push("/payroll/due")} testID="open-due" />
        </CardBox>
      </Section>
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
                  sub={p?.leftOn ? c.left(dayShort(p.leftOn)) : null}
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
function DraftHero({ draft, first, canPay }: { draft: PayDraft; first: boolean; canPay: boolean }) {
  const month = monthOnly(draft.month);
  const totals = draftTotals(draft);
  const held = draft.people.filter((p) => p.heldReason).length;
  const ready = draft.open && draft.toFix === 0;
  return (
    <>
      <MoneyHero
        kicker={c.run.draft(month)}
        value={rupees(totals.net)}
        sub={first && !draft.open ? c.run.startSub : c.run.toPay(totals.people, held)}
        figures={[
          { key: "earned", value: rupees(totals.gross), label: c.run.earned },
          { key: "off", value: rupees(totals.cuts), label: c.run.off },
        ]}
        testID="payroll-month"
      >
        <HeroGo title={ready && canPay ? c.run.ready(month) : draft.open ? c.run.open(month) : c.run.seeDraft} icon={ready ? "check" : "wallet"} onPress={() => openMonth(draft.month)} testID="payroll-open" />
      </MoneyHero>
      <Steps at={ready ? 1 : 0} />
    </>
  );
}

function MonthHero({ info, latest, canPay }: { info: PayReady; latest: PayrollHome["latest"]; canPay: boolean }) {
  const open = () => router.push("/payroll");
  if (!latest)
    return (
      <MoneyHero kicker={c.title} value={monthOnly(info.nextMonth.month)} sub={info.nextMonth.way === "full" ? c.run.startSub : t.soon(dayShort(info.nextMonth.dueOn))} testID="payroll-month">
        <HeroGo title={t.see} icon="wallet" onPress={open} testID="payroll-open" />
      </MoneyHero>
    );
  const net = paise(latest.net);
  const paid = paise(latest.paid);
  const left = net - paid;
  const full = latest.way === "full";
  const rest = latest.people - latest.paidPeople;
  const steps = full ? <Steps at={left <= ZERO && !latest.held && !latest.leftOut ? 3 : 2} /> : null;
  if (latest.people > 0 && left <= ZERO)
    return (
      <>
      <MoneyHero look="done" kicker={monthOnly(latest.month)} value={t.allPaid} sub={t.allPaidSub(rupees(net), latest.people)} testID="payroll-month">
        <HeroGo title={t.see} icon="wallet" onPress={open} testID="payroll-open" />
      </MoneyHero>
      {steps}
      </>
    );
  return (
    <>
    <MoneyHero
      kicker={monthOnly(latest.month)}
      value={rupees(wire(left))}
      sub={paid > ZERO ? t.paidOf(rupees(paid), rupees(net)) : full ? c.run.toPay(rest, latest.held) : t.sub(rest, dayShort(`${info.nextMonth.month}-${String(info.settings.dueDay).padStart(2, "0")}`))}
      bar={paid > ZERO && net > ZERO ? Number((paid * 100n) / net) / 100 : null}
      testID="payroll-month"
    >
      <HeroGo title={canPay ? t.markPaid : t.see} icon="check" onPress={open} testID="payroll-open" />
    </MoneyHero>
    {steps}
    </>
  );
}

const styles = StyleSheet.create({ loading: { gap: spacing.md } });
