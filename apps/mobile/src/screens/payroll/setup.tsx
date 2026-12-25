import { useEffect, useRef, useState } from "react";
import { BackHandler, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, useSave } from "../staff-days/data";
import { Frame } from "../staff-days/ready";
import { Big, CardBox, Face, Hint, Line, Option, Pills, Refusal, Section, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { groupOf, sameNames, underName, usePayScope } from "./data";
import type { PayPerson, PayWay } from "./data";
import { EMPTY_ROW, ZERO, dueDate, lastCheck, paise, reasonFor, reasonOf, rowIsSet, rowProblem, rupees, shiftMonth, usualOf } from "./logic";
import type { SetupRow } from "./logic";
import { DueDay, readDay } from "./due-day";
import { Foot } from "./parts";
import { Amount } from "./sheets";

const t = c.setup;
const keyOf = (schoolId: string) => `mskool.payroll-setup.${schoolId}`;
type Rows = Record<string, SetupRow>;

/** The first visit: type every salary one person after another, choose the first month, start (frames 66 to 71). */
export function PayrollSetup({ today }: { today: string }) {
  const { scope, can, isLocked } = usePayScope();
  const page = trpc.payroll.salaries.useQuery(scope, { enabled: can.manage });
  const [rows, setRows] = useState<Rows | null>(null);
  const { schoolId } = scope;

  // What was typed survives a closed app. It holds salaries, so it is cleared the moment payroll starts.
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(keyOf(schoolId))
      .then((saved) => live && setRows(saved ? (JSON.parse(saved) as Rows) : {}))
      .catch(() => live && setRows({}));
    return () => {
      live = false;
    };
  }, [schoolId]);

  if (!can.manage) return <Frame title={c.title}><EmptyState icon="wallet" title={c.home.startAsk} message={c.home.startAskSub} /></Frame>;
  if (page.error && !page.data) return <Frame title={t.title}><ErrorCard cause={page.error} onRetry={() => void page.refetch()} /></Frame>;
  if (!page.data || !rows) return <Frame title={t.title}><Skeleton height={420} /></Frame>;
  // Someone who left part way through the first month is still owed for those days.
  const oldest = `${shiftMonth(today.slice(0, 7), -1)}-01`;
  const people = page.data.people.filter((p) => !p.leftOn || p.leftOn >= oldest);
  if (!people.length) return <Frame title={t.title}><EmptyState icon="person" title={t.noStaff} message={t.noStaffSub} /></Frame>;
  return <Run key={schoolId} today={today} people={people} saved={rows} isLocked={isLocked} />;
}

function Run({ today, people, saved, isLocked }: { today: string; people: readonly PayPerson[]; saved: Rows; isLocked: (p: PayPerson) => boolean }) {
  const { scope } = usePayScope();
  const [rows, setRowsState] = useState<Rows>(saved);
  const [at, setAt] = useState<"list" | "month" | string>("list");
  const typing = people.filter((p) => !isLocked(p));
  const toType = typing.filter((p) => !rowIsSet(rows[p.staffId]));
  const typed = typing.filter((p) => rowIsSet(rows[p.staffId]));
  const wrong = typing.filter((p) => rows[p.staffId] && rowProblem(rows[p.staffId]!));
  const own = people.filter((p) => isLocked(p));
  const person = typing.find((p) => p.staffId === at);
  const twins = sameNames(people);
  const under = (p: PayPerson) => underName(p, twins.has(p.staffId));

  // Android's back button steps back inside the set-up before leaving it.
  useEffect(() => {
    if (at === "list") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setAt("list");
      return true;
    });
    return () => sub.remove();
  }, [at]);

  const setRow = (staffId: string, row: SetupRow) =>
    setRowsState((was) => {
      const next = { ...was, [staffId]: row };
      void AsyncStorage.setItem(keyOf(scope.schoolId), JSON.stringify(next)).catch(() => undefined);
      return next;
    });

  if (at === "month") return <FirstMonth today={today} people={typing} rows={rows} onBack={() => setAt("list")} />;
  if (person) {
    const i = typing.indexOf(person);
    const after = [...typing.slice(i + 1), ...typing.slice(0, i)].find((p) => !rowIsSet(rows[p.staffId]));
    return <One person={person} at={i + 1} of={typing.length} row={rows[person.staffId] ?? EMPTY_ROW} onChange={(row) => setRow(person.staffId, row)} onBack={() => setAt("list")} onNext={() => setAt(after ? after.staffId : "list")} last={!after} />;
  }
  const next = wrong[0] ?? toType[0];
  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footer={
        <View style={styles.foot}>
          {next ? <Big title={t.goOn(next.name)} onPress={() => setAt(next.staffId)} testID="setup-go-on" /> : null}
          {typed.length && !wrong.length ? <Big title={t.choose} tone={next ? "plain" : "go"} onPress={() => setAt("month")} testID="setup-month" /> : null}
        </View>
      }
    >
      <Strip tone="neutral" icon="document" title={t.excel} text={t.excelSub} />
      <View style={styles.progress}>
        <View style={[styles.done, { width: `${(typed.length / Math.max(1, typing.length)) * 100}%` }]} />
      </View>
      {wrong.length ? <Refusal text={t.fix(wrong.length)} /> : null}
      {toType.length ? (
        <Section title={t.toType} right={c.people(toType.length)}>
          <CardBox>
            {toType.map((p, i) => (
              <Line key={p.staffId} last={i === toType.length - 1} leading={<Face name={p.name} group={groupOf(p)} />} title={p.name} sub={under(p)} right={<SmallButton tone="good" title={t.type} accessibilityLabel={`${t.type}, ${p.name}`} onPress={() => setAt(p.staffId)} testID={`type-${p.employeeCode}`} />} onPress={() => setAt(p.staffId)} />
            ))}
          </CardBox>
        </Section>
      ) : null}
      {typed.length ? (
        <Section title={t.typed} right={c.people(typed.length)}>
          <CardBox>
            {typed.map((p, i) => {
              const row = rows[p.staffId]!;
              const problem = rowProblem(row);
              return (
                <Line
                  key={p.staffId}
                  last={i === typed.length - 1}
                  leading={<Face name={p.name} group={groupOf(p)} />}
                  title={p.name}
                  sub={problem ? [under(p), t.problem[problem]].filter(Boolean).join(" · ") : lastCheck(row).state === "open" ? [under(p), t.differs].filter(Boolean).join(" · ") : under(p)}
                  subTone={problem ? colors.tone.critical.fg : lastCheck(row).state === "open" ? colors.tone.caution.fg : undefined}
                  right={<ThemedText variant="bodyStrong">{row.kind === "none" ? c.salaries.notPaid : rupees(row.amount)}</ThemedText>}
                  onPress={() => setAt(p.staffId)}
                  testID={`typed-${p.employeeCode}`}
                />
              );
            })}
          </CardBox>
          <Hint>{`${t.kept}.`}</Hint>
        </Section>
      ) : null}
      {own.length ? (
        <CardBox style={styles.own}>
          <Line last leading={<Face name={own[0]!.name} group={groupOf(own[0]!)} />} title={own[0]!.name} sub={[under(own[0]!), t.own].filter(Boolean).join(" · ")} />
        </CardBox>
      ) : null}
    </ScreenFrame>
  );
}

/**
 * One person, all at once: salary, cuts, and anything from before mskool (frame 70).
 * Not keyed by person: a new page wouldn't know the keyboard is already open,
 * and its button would sit behind it.
 */
function One({ person, at, of, row, onChange, onBack, onNext, last }: { person: PayPerson; at: number; of: number; row: SetupRow; onChange: (row: SetupRow) => void; onBack: () => void; onNext: () => void; last: boolean }) {
  const scroll = useRef<ScrollView>(null);
  useEffect(() => scroll.current?.scrollTo({ y: 0, animated: false }), [person.staffId]);
  const set = (part: Partial<SetupRow>) => onChange({ ...row, ...part });
  const problem = rowProblem(row);
  const paid = row.kind !== "none";
  const ready = rowIsSet(row) && !problem;
  const { state: check, diff } = lastCheck(row);
  return (
    <ScreenFrame
      title={person.name}
      scrollRef={scroll}
      meta={t.count(at, of)}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      onBack={onBack}
      footer={
        ready && row.kind === "monthly" ? (
          <Foot label={t.usual} amount={rupees(usualOf(row))}>
            <Big title={last ? c.save : t.nextPerson} onPress={onNext} testID="setup-next" />
          </Foot>
        ) : (
          <Big title={ready ? (last ? c.save : t.nextPerson) : t.skip} tone={ready ? "go" : "plain"} disabled={Boolean(problem)} onPress={onNext} testID="setup-next" />
        )
      }
    >
      <Pills scroll value={row.kind} onChange={(kind) => set({ kind })} options={(["monthly", "daily", "none"] as const).map((v) => ({ value: v, label: c.salary.kinds[v] }))} testIDPrefix="kind" />
      {paid ? (
        <>
          <Amount key={person.staffId} label={row.kind === "daily" ? c.salary.amountDaily : c.salary.amountMonthly} value={row.amount} onChange={(amount) => set({ amount })} big autoFocus={!row.amount} error={problem === "salary" ? t.problem.salary : null} testID="setup-amount" />
          <View style={styles.row}>
            <Amount style={styles.grow} label={c.slip.pf} placeholder={t.none} value={row.pf} onChange={(pf) => set({ pf })} testID="setup-pf" />
            <Amount style={styles.grow} label={c.slip.professionalTax} placeholder={t.none} value={row.tax} onChange={(tax) => set({ tax })} testID="setup-tax" />
          </View>
          {problem === "cuts" ? <Refusal text={t.problem.cuts} /> : null}
        </>
      ) : (
        <Hint>{c.salary.noneNote}</Hint>
      )}
      <Section title={t.old} right={t.oldHint} />
      <Amount label={t.advance} placeholder={t.none} value={row.advance} onChange={(advance) => set({ advance, ...(advance ? {} : { back: "" }) })} testID="setup-advance" />
      {paise(row.advance) > ZERO ? <Amount label={t.back} placeholder={row.advance} value={row.back} onChange={(back) => set({ back })} error={problem === "back" ? t.problem.back : null} testID="setup-back-amount" /> : null}
      <Amount label={t.owed} placeholder={t.none} value={row.owed} onChange={(owed) => set({ owed })} testID="setup-owed" />
      {row.kind === "monthly" ? (
        <>
          <Section title={t.check} />
          <Amount label={t.lastPaid} placeholder={t.none} value={row.last ?? ""} onChange={(value) => set({ last: value })} testID="setup-last" />
          {check === "open" || check === "answered" ? (
            <>
              <Hint>{t.lastDiff(rupees(diff > ZERO ? diff : -diff), diff > ZERO)}</Hint>
              <View style={styles.why}>
                {t.reasons.map((reason) => (
                  <Option key={reason} title={reason} on={reasonOf(row, diff) === reason} onPress={() => set({ why: reasonFor(reason, diff) })} testID={`why-${reason}`} />
                ))}
              </View>
            </>
          ) : (
            <Hint>{check === "same" ? t.lastSame : t.lastNote}</Hint>
          )}
        </>
      ) : null}
    </ScreenFrame>
  );
}

function FirstMonth({ today, people, rows, onBack }: { today: string; people: readonly PayPerson[]; rows: Rows; onBack: () => void }) {
  const { scope } = usePayScope();
  const start = trpc.payroll.start.useMutation();
  const { pending, error, save } = useSave(() => {
    void AsyncStorage.removeItem(keyOf(scope.schoolId)).catch(() => undefined);
    router.replace("/payroll");
  });
  const now = today.slice(0, 7);
  const [first, setFirst] = useState(now);
  const [day, setDay] = useState("1");
  const [way, setWay] = useState<PayWay>("track");
  const n = readDay(day);
  const set = people.filter((p) => rowIsSet(rows[p.staffId]));
  const monthly = set.reduce((sum, p) => (rows[p.staffId]!.kind === "monthly" ? sum + paise(rows[p.staffId]!.amount) : sum), ZERO);
  const last = shiftMonth(now, -1);
  const next = shiftMonth(now, 1);
  const full = way === "full";
  // Only full payroll works the pay out, so only there can a wrong salary hide (G14).
  const open = full ? set.filter((p) => lastCheck(rows[p.staffId]).state === "open") : [];
  const added = (m: string) => full ? t.fullNow(monthOnly(m)) : t.nowSub(dayShort(dueDate(m, n ?? 1)));
  return (
    <ScreenFrame
      title={t.first}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      onBack={onBack}
      footer={
        <Foot label={c.people(set.length)} amount={t.total(rupees(monthly))}>
          <Big
            title={t.start}
            loading={pending || start.isSuccess}
            disabled={(n === null && !full) || open.length > 0}
            onPress={() =>
              void save(() =>
                start.mutateAsync({
                  ...scope,
                  way,
                  firstMonth: first,
                  dueDay: n ?? 1,
                  people: set.map((p) => {
                    const r = rows[p.staffId]!;
                    const paid = r.kind !== "none";
                    return { staffId: p.staffId, payKind: r.kind, amount: paid ? r.amount : "0", pf: (paid && r.pf) || "0", professionalTax: (paid && r.tax) || "0", advanceOwed: r.advance || "0", ...(r.back ? { advanceMonthly: r.back } : {}), salaryOwed: r.owed || "0" };
                  }),
                }),
              )
            }
            testID="start-payroll"
          />
        </Foot>
      }
    >
      <ThemedText variant="name" style={styles.ask}>
        {c.settings.how}
      </ThemedText>
      <View style={styles.options}>
        {(["track", "full"] as const).map((v) => (
          <Option key={v} title={c.settings[v]} sub={c.settings[`${v}Sub`]} on={v === way} onPress={() => setWay(v)} testID={`way-${v}`} />
        ))}
      </View>
      <ThemedText variant="name" style={styles.askNext}>
        {t.firstTitle}
      </ThemedText>
      <View style={styles.options}>
        <Option title={t.last(monthOnly(last))} sub={full ? t.fullLast(monthOnly(last)) : dueDate(last, n ?? 1) <= today ? t.lastSub : added(last)} on={first === last} onPress={() => setFirst(last)} testID="first-last" />
        <Option title={t.now(monthOnly(now))} sub={added(now)} on={first === now} onPress={() => setFirst(now)} testID="first-now" />
        <Option title={t.next(monthOnly(next))} sub={added(next)} on={first === next} onPress={() => setFirst(next)} testID="first-next" />
      </View>
      {full ? null : (
        <Section title={c.settings.day}>
          <DueDay value={day} onChange={setDay} />
        </Section>
      )}
      {people.length > set.length ? <Hint>{t.later(people.length - set.length)}</Hint> : null}
      {open.length ? <Strip tone="caution" icon="info" title={t.openTitle(open.length)} text={t.openSub(open.map((p) => p.name).join(", "))} onPress={onBack} testID="check-last" /> : null}
      <Refusal text={error} />
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  foot: { alignSelf: "stretch", gap: spacing.sm },
  progress: { height: 6, borderRadius: 3, marginTop: spacing.md, backgroundColor: "#D8DCE5", overflow: "hidden" },
  done: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  row: { flexDirection: "row", gap: spacing.sm },
  own: { marginTop: spacing.lg },
  ask: { marginBottom: spacing.md },
  askNext: { marginTop: spacing.xl, marginBottom: spacing.md },
  options: { gap: spacing.sm },
  why: { gap: spacing.sm, marginTop: spacing.sm },
});
