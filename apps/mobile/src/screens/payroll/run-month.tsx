import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ScreenFrame } from "../../components/screen-frame";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, matches } from "../staff-days/data";
import { Big, CardBox, Hint, MonthBar, Refusal, Section, Strip, monthOnly } from "../staff-days/ui";
import { ChangedList } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { byId, paidLine, payable, sameNames, slipTarget, useDocument, usePayScope } from "./data";
import type { PayDraft, PayMonth } from "./data";
import { ZERO, paise, rupees, signedRupees } from "./logic";
import { monthCopy as m } from "./month-copy";
import { FIND_FROM, Find, MoneyEnd, Amount } from "./parts";
import type { SumRow } from "./parts";
import type { PayReady } from "./ready";
import { counts, draftGroups, isStuck, runRows, sumParts, totalsOf, usualOf } from "./run-logic";
import type { PayParts } from "./run-logic";
import { FixList, PayingTop, PersonLine, StateTag, ToPayLine, earlierRow, openPerson, useMonthBefore } from "./run-parts";
import { FinaliseSheet, WaitingLines, WrongSheet } from "./run-sheets";
import { notes, usualCuts, usualWords, whoNotes, whyOf } from "./run-words";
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

/** The button that makes it final. Until it can be pressed, one quiet line says what is in the way. */
function FinaliseFoot({ draft, stuck, onPress }: { draft: PayDraft; stuck: readonly Row[]; onPress: () => void }) {
  const { can } = usePayScope();
  const stop = !draft.open ? t.from(dayShort(draft.opensOn)) : draft.toFix ? t.fixFirst(draft.toFix) : !can.pay ? t.someoneElse : draft.ready === 0 ? t.noneReady : null;
  if (!stop) return <Big title={t.finalise(monthOnly(draft.month))} icon="lock" onPress={onPress} testID="finalise" />;
  return (
    <>
      <ThemedText variant="meta" style={styles.stop}>
        {stop}
      </ThemedText>
      {draft.open && stuck.length && can.manage ? <Big title={t.fixPeople(stuck.length)} onPress={() => openPerson(stuck[0]!.staffId, draft.month)} testID="fix-first" /> : null}
    </>
  );
}

const PARTS: readonly (keyof PayParts)[] = ["salary", "notHere", "unpaid", "suspended", "extra", "regular", "oneTime"];
/** People a total leaves out are counted beside it, so the total never quietly misses them. */
const outRow = (key: string, label: string, n: number): SumRow[] => (n ? [{ key, label, value: c.people(n) }] : []);

function Draft({ data, rows, bar, pull }: { data: PayMonth; rows: readonly Row[]; bar: React.ReactNode; pull: Pull }) {
  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState(false);
  const before = useMonthBefore(data);
  const { draft } = data;
  const people = byId(data.people);
  const twins = sameNames(data.people);
  const usual = usualOf(data, before);
  const { fix, different, same, held } = draftGroups(rows, usual);
  const long = rows.length > FIND_FROM;
  const finding = long && query.trim() !== "";
  const found = finding ? rows.filter((r) => matches(r.person, query)) : [];
  const counted = rows.filter((r) => counts(r, false));
  const totals = totalsOf(counted);
  const parts = sumParts(counted);
  // What a tracked month held back is inside its total and not in this one, so only two full months compare.
  const last = before?.way === "full" ? totalsOf(runRows(before).filter((r) => counts(r, true))).net : null;
  const gap = last === null ? ZERO : totals.net - last;
  const lastName = before ? monthOnly(before.month) : "";
  const compared = last === null || !totals.people ? null : gap === ZERO ? m.sameAs(lastName) : m.than(rupees(gap < ZERO ? -gap : gap), gap > ZERO, lastName);

  const line = (r: Row, i: number, list: readonly Row[], plain = false) => {
    const bad = isStuck(r.state);
    const why = plain && r.slip ? notes([usualWords(r.slip), r.state === "unmarked" && t.why.notMarked(r.draft!.unmarked.length)]) : notes([whyOf(r, usual.get(r.staffId)), r.slip && usualCuts(r.slip)]);
    return (
      <PersonLine
        key={r.staffId}
        last={i === list.length - 1}
        person={r.person}
        under={notes([why, twins.has(r.staffId) && r.person.employeeCode])}
        tone={bad ? colors.tone.caution.fg : undefined}
        right={bad ? <StateTag state={r.state} /> : <MoneyEnd amount={r.slip ? rupees(r.slip.net) : "—"} amountTone={r.held !== null ? colors.muted : undefined} word={finding && r.held !== null ? c.status.held : null} />}
        onPress={() => openPerson(r.staffId, data.month)}
        testID={`person-${r.person.employeeCode}`}
      />
    );
  };

  return (
    <ScreenFrame
      title={monthOnly(data.month)}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      {...pull}
      footer={
        draft && rows.length ? (
          <View style={styles.foot}>
            <FinaliseFoot draft={draft} stuck={fix} onPress={() => setAsking(true)} />
          </View>
        ) : undefined
      }
    >
      {bar}
      {!draft || !rows.length ? (
        <>
          <EmptyState icon="wallet" title={c.month.empty} message={c.month.emptySub} style={styles.gap} />
          <ChangedList data={data} />
        </>
      ) : (
        <>
          <View style={styles.gap}>
            <Amount
              label={m.draftToPay}
              value={rupees(totals.net)}
              sub={[m.forPeople(totals.people), compared].filter(Boolean).join(", ")}
              rows={[
                ...PARTS.filter((k) => k === "salary" || parts[k] !== ZERO).map((k) => ({ key: k, label: m.sums[k], value: signedRupees(parts[k], k === "extra") })),
                ...earlierRow(data),
                ...outRow("held", m.heldOut, held.length),
              ]}
              testID="month-hero"
            >
              <ThemedText variant="meta" style={styles.under}>
                {m.earnedAndOff(rupees(totals.gross), rupees(totals.cuts))}
              </ThemedText>
            </Amount>
          </View>
          <FixList draft={draft} people={people} />
          <ChangedList data={data} />
          {draft.unpaidFrom === "typed" ? <Strip tone="neutral" icon="info" text={t.typed} /> : null}
          {long ? <Find value={query} onChange={setQuery} testID="find-person" /> : null}
          {finding && !found.length ? <Hint>{c.salaries.noMatch}</Hint> : null}
          {finding ? (
            <Group title={m.found} rows={found}>{(r, i) => line(r, i, found)}</Group>
          ) : (
            <>
              <Group title={m.different} rows={different}>{(r, i) => line(r, i, different)}</Group>
              <Group title={m.same} rows={same}>{(r, i) => line(r, i, same, true)}</Group>
              <Group title={c.status.held} rows={held}>{(r, i) => line(r, i, held)}</Group>
            </>
          )}
        </>
      )}
      {asking && draft ? <FinaliseSheet draft={draft} people={people} onClose={() => setAsking(false)} /> : null}
    </ScreenFrame>
  );
}

function Group({ title, rows, children }: { title: string; rows: readonly Row[]; children: (row: Row, i: number) => React.ReactNode }) {
  if (!rows.length) return null;
  return (
    <Section title={title} right={String(rows.length)}>
      <CardBox>{rows.map(children)}</CardBox>
    </Section>
  );
}

/** Finalised: who is still to be paid comes first, and paid plus left is always the month's total (frame 40). */
function Final({ info, data, rows, bar, pull }: { info: PayReady; data: PayMonth; rows: readonly Row[]; bar: React.ReactNode; pull: Pull }) {
  const { scope, can, isLocked } = usePayScope();
  const print = trpc.payroll.print.slips.useMutation();
  const doc = useDocument();
  const [wrong, setWrong] = useState(false);
  const [query, setQuery] = useState("");
  const [paying, setPaying] = useState<Row | null>(null);
  const people = byId(data.people);
  const twins = sameNames(data.people);
  const totals = totalsOf(rows.filter((r) => counts(r, true)));
  const isPaid = (r: Row) => r.state === "slip" && r.slip !== null && paise(r.slip.left) <= ZERO;
  const paid = rows.filter(isPaid);
  const open = rows.filter((r) => r.state === "slip" && !isPaid(r));
  const held = rows.filter((r) => r.held !== null);
  const left = rows.filter((r) => r.held === null && r.draft !== null);
  const long = rows.length > FIND_FROM;
  const found = (list: readonly Row[]) => (long ? list.filter((r) => matches(r.person, query)) : list);
  const [openShown, paidShown, heldShown, leftShown] = [found(open), found(paid), found(held), found(left)];
  const toPay = data.slips.filter(payable);
  const month = monthOnly(data.month);
  const done = paid.length > 0 && paid.length === rows.length;
  const target = paying?.slip?.id ? slipTarget({ ...paying.slip, id: paying.slip.id }, paying.person.name) : null;
  const row = (r: Row, i: number, list: readonly Row[]) => ({ last: i === list.length - 1, person: r.person, onPress: () => openPerson(r.staffId, data.month) });
  const code = (r: Row) => twins.has(r.staffId) && r.person.employeeCode;

  return (
    <ScreenFrame
      title={month}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      action={data.slips.length ? { label: c.month.share, icon: "share", iconOnly: true, onPress: () => void doc.run("share", () => print.mutateAsync({ ...scope, slipIds: data.slips.map((s) => s.id) }), `${c.month.share}, ${month}`), testID: "share-slips" } : undefined}
      overflowAction={(can.manage && data.next) || (can.pay && data.reopen === "yes") ? { label: t.more, icon: "moreVertical", iconOnly: true, onPress: () => setWrong(true), testID: "month-wrong" } : undefined}
      {...pull}
      footerVariant="floating"
      footer={toPay.length && can.pay ? <Big title={m.payAll(toPay.length)} onPress={() => router.push({ pathname: "/payroll/pay", params: { month: data.month } })} testID="pay-many" /> : undefined}
    >
      {bar}
      <Refusal text={doc.error} />
      <PayingTop
        data={data}
        net={totals.net}
        paid={totals.paid}
        done={paid.length}
        of={totals.people}
        finished={done}
        sums={[
          { key: "earned", value: rupees(totals.gross), label: t.earned },
          { key: "off", value: signedRupees(-totals.cuts), label: m.deductions },
        ]}
        out={[...outRow("held", m.heldOut, held.length), ...outRow("notFinal", m.notFinalOut, left.length), ...outRow("changed", m.daysChanged, new Set(data.changed.map((x) => x.staffId)).size)]}
      >
        <ThemedText variant="meta" style={styles.under}>
          {data.addedOn ? m.finalisedOn(dayShort(data.addedOn), data.by) : t.final(month)}
        </ThemedText>
      </PayingTop>
      {long ? (
        <>
          <Find value={query} onChange={setQuery} testID="find-person" />
          {!openShown.length && !paidShown.length && !heldShown.length && !leftShown.length ? <Hint>{c.salaries.noMatch}</Hint> : null}
        </>
      ) : null}
      <Group title={c.status.toPay} rows={openShown}>
        {(r, i) => <ToPayLine key={r.staffId} {...row(r, i, openShown)} slip={r.slip!} twin={twins.has(r.staffId)} onPay={can.pay ? () => setPaying(r) : undefined} />}
      </Group>
      <Group title={c.status.paid} rows={paidShown}>
        {(r, i) => (
          <PersonLine
            key={r.staffId}
            {...row(r, i, paidShown)}
            under={notes([(r.slip?.id && paidLine(data.payments, r.slip.id)) || whyOf(r), paise(r.slip!.net) <= ZERO && c.status.none, ...whoNotes(r.person, twins.has(r.staffId))])}
            right={<MoneyEnd amount={rupees(r.slip!.net)} />}
            testID={`person-${r.person.employeeCode}`}
          />
        )}
      </Group>
      <Group title={c.status.held} rows={heldShown}>
        {(r, i) => <PersonLine key={r.staffId} {...row(r, i, heldShown)} under={notes([whyOf(r), code(r)])} right={<MoneyEnd amount={r.slip ? rupees(r.slip.net) : "—"} amountTone={colors.muted} />} testID={`person-${r.person.employeeCode}`} />}
      </Group>
      <Group title={m.notFinal} rows={leftShown}>
        {(r, i) => (
          <PersonLine
            key={r.staffId}
            {...row(r, i, leftShown)}
            under={notes([whyOf(r), code(r)])}
            tone={colors.tone.caution.fg}
            right={isStuck(r.state) ? <StateTag state={r.state} /> : <MoneyEnd amount={r.slip ? rupees(r.slip.net) : "—"} amountTone={colors.muted} />}
            testID={`person-${r.person.employeeCode}`}
          />
        )}
      </Group>
      {data.next?.lines.length ? <WaitingLines next={data.next} people={people} isLocked={isLocked} /> : null}
      <ChangedList data={data} />
      {data.isLatest ? open.length + held.length + left.length ? <Hint>{t.foot(monthOnly(info.nextMonth.month), dayShort(info.nextMonth.dueOn))}</Hint> : null : <Hint>{c.month.old}</Hint>}
      {wrong ? <WrongSheet data={data} isLocked={isLocked} onClose={() => setWrong(false)} /> : null}
      {paying && target ? <PaySheet person={paying.person} targets={[target]} today={info.today} onClose={() => setPaying(null)} /> : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({ gap: { marginTop: spacing.md }, foot: { alignSelf: "stretch", gap: spacing.sm }, under: { marginTop: -spacing.sm, paddingHorizontal: spacing.xs }, stop: { textAlign: "center", paddingVertical: spacing.sm } });
