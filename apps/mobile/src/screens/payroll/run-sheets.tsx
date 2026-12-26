import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import type { AppIconName } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { newId } from "../../lib/new-id";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { firstName, useSave } from "../staff-days/data";
import { Big, Face, Field, Hint, Label, Line, Option, Pills, Refusal, Section, Sheet, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { groupOf, sameNames, underName, usePayScope } from "./data";
import type { DraftPerson, PayDraft, PayMonth, PayPerson } from "./data";
import { ZERO, paise, payForDays, readHalves, rupees, signedRupees, sum, wire } from "./logic";
import { fewNames } from "./run-logic";
import { Fold } from "./run-parts";
import { Amount, ReasonSheet } from "./sheets";

/** Full payroll's questions (ADR-091): everything that can be said about a draft, and making it final. */

/** One answer about one person's month. The draft works itself out again. */
export function useAnswer(onDone?: () => void) {
  const { scope } = usePayScope();
  const answer = trpc.payroll.draft.answer.useMutation();
  const { pending, error, save } = useSave(onDone);
  type Change = Omit<Parameters<typeof answer.mutateAsync>[0], "organizationId" | "schoolId" | "staffId" | "month">;
  return { pending, error, answer: (staffId: string, month: string, change: Change) => void save(() => answer.mutateAsync({ ...scope, staffId, month, ...change })) };
}

const face = (person: PayPerson) => <Face name={person.name} group={groupOf(person)} size={46} />;

/** What locks, who is left out, and the total that was checked (frame 37). */
export function FinaliseSheet({ draft, people, onClose }: { draft: PayDraft; people: ReadonlyMap<string, PayPerson>; onClose: () => void }) {
  const { scope } = usePayScope();
  const finalise = trpc.payroll.draft.finalise.useMutation();
  const { pending, error, save } = useSave(onClose);
  const t = c.finalise;
  const month = monthOnly(draft.month);
  const held = draft.people.filter((p) => p.heldReason);
  const few = fewNames(held.map((p) => people.get(p.staffId)?.name ?? ""));
  const typed = draft.unpaidFrom === "typed";
  const rows: { icon: AppIconName; tone: string; text: string }[] = [
    { icon: "check", tone: colors.accentDeep, text: typed ? t.typed : draft.countUnmarked && draft.unmarked.length ? t.counted : t.marked },
    ...(held.length ? [{ icon: "person" as const, tone: colors.tone.caution.fg, text: t.held(few.more ? t.andMore(few.names, few.more) : few.names, held.length) }] : []),
    { icon: "lock", tone: colors.ink, text: typed ? t.locksTyped : t.locks(month) },
    { icon: "document", tone: colors.ink, text: t.staff },
  ];
  return (
    <Sheet
      title={t.title(month)}
      sub={t.sub(draft.ready, rupees(draft.net))}
      onClose={onClose}
      locked={pending}
      testID="finalise-sheet"
      footer={
        <>
          <Big title={t.go(draft.ready)} icon="lock" loading={pending} onPress={() => void save(() => finalise.mutateAsync({ ...scope, month: draft.month, people: draft.ready, net: draft.net }))} testID="finalise-go" />
          <Big title={t.notYet} tone="plain" disabled={pending} onPress={onClose} />
        </>
      }
    >
      <View style={styles.grey}>
        {rows.map((r) => (
          <View key={r.text} style={styles.fact}>
            <AppIcon name={r.icon} size={19} color={r.tone} />
            <ThemedText variant="bodyStrong" style={styles.grow}>
              {r.text}
            </ThemedText>
          </View>
        ))}
      </View>
      <Hint>{t.note}</Hint>
      <Refusal text={error} />
    </Sheet>
  );
}

/** A mistake in a final month: put it right in the next one, or reopen it while nobody is paid (frame 41). */
export function WrongSheet({ data, isLocked, onClose }: { data: PayMonth; isLocked: (p: PayPerson) => boolean; onClose: () => void }) {
  const { scope, can } = usePayScope();
  const reopen = trpc.payroll.draft.reopen.useMutation();
  const { pending, error, save } = useSave(onClose);
  const t = c.wrong;
  const month = monthOnly(data.month);
  const next = data.next && can.manage ? data.next.month : null;
  const canReopen = data.reopen === "yes" && can.pay;
  const [choice, setChoice] = useState<"correct" | "reopen">(next ? "correct" : "reopen");
  const [reason, setReason] = useState("");
  const [who, setWho] = useState<PayPerson | null>(null);
  const finalised = new Set(data.slips.filter((s) => !s.held).map((s) => s.staffId));
  const people = data.people.filter((p) => finalised.has(p.staffId) && !isLocked(p)).sort((a, b) => a.name.localeCompare(b.name));
  const twins = sameNames(people);
  // Amounts typed by hand for this month stay in the next one, so fixing the month too would count them twice.
  const typed = (data.next?.lines ?? []).filter((l) => l.kind === "correction" && l.forMonth === data.month);
  const list = typed.map((l) => `${data.people.find((p) => p.staffId === l.staffId)?.name ?? ""} ${signedRupees(l.amount, true)}`).join(", ");
  if (who && next) return <LineSheet person={who} month={next} fixes={data.month} onClose={onClose} />;
  return (
    <Sheet
      title={t.title(month)}
      sub={data.reopen === "yes" ? t.notPaid : data.reopen === "later" ? t.later : t.paid(month)}
      onClose={onClose}
      locked={pending}
      testID="wrong-sheet"
      footer={choice === "reopen" && canReopen ? <Big title={t.reopenGo(month)} tone="bad" loading={pending} disabled={reason.trim().length < 3} onPress={() => void save(() => reopen.mutateAsync({ ...scope, month: data.month, reason: reason.trim() }))} testID="reopen-go" /> : undefined}
    >
      <View style={styles.options}>
        {next ? <Option title={t.correct(monthOnly(next))} sub={t.correctSub(monthOnly(next))} on={choice === "correct"} onPress={() => setChoice("correct")} testID="wrong-correct" /> : null}
        {can.pay ? <Option title={t.reopen(month)} sub={canReopen ? t.reopenSub : t.reopenOff} on={choice === "reopen"} disabled={!canReopen || pending} onPress={() => setChoice("reopen")} testID="wrong-reopen" /> : null}
      </View>
      {choice === "correct" && next ? (
        <Section title={t.pick}>
          <View style={styles.list}>
            {people.map((p, i) => (
              <Line key={p.staffId} last={i === people.length - 1} leading={<Face name={p.name} group={groupOf(p)} />} title={p.name} sub={underName(p, twins.has(p.staffId))} onPress={() => setWho(p)} testID={`wrong-${p.employeeCode}`} />
            ))}
          </View>
        </Section>
      ) : canReopen ? (
        <>
          {data.next && typed.length ? <Strip tone="caution" icon="warningCircle" text={t.twice(monthOnly(data.next.month), month, list)} /> : null}
          <Field label={c.why} placeholder={t.reopenPh} value={reason} maxLength={255} onChangeText={setReason} testID="reopen-why" />
        </>
      ) : null}
      <Refusal text={error} />
    </Sheet>
  );
}

/** A bonus or a one-time cut on a draft, or with `fixes`, a correction for a month that is already final. */
export function LineSheet({ person, month, fixes, start, onClose }: { person: PayPerson; month: string; fixes?: string; start?: { label: string; direction: "add" | "cut"; amount: bigint }; onClose: () => void }) {
  const { scope } = usePayScope();
  const add = trpc.payroll.draft.addLine.useMutation();
  const { pending, error, save } = useSave(onClose);
  const [id] = useState(() => newId());
  const [label, setLabel] = useState(start?.label ?? "");
  const [direction, setDirection] = useState<"add" | "cut">(start?.direction ?? "add");
  const [amount, setAmount] = useState(start ? String(start.amount / 100n) : "");
  const t = c.line;
  const typed = paise(amount);
  const to = monthOnly(month);
  return (
    <Sheet
      title={fixes ? person.name : t.title}
      sub={fixes ? t.fixSub(monthOnly(fixes), to) : t.sub(to)}
      leading={fixes ? face(person) : undefined}
      onClose={onClose}
      locked={pending}
      testID="line-sheet"
      footer={
        <Big
          title={typed > ZERO ? (fixes ? c.wrong.addTo(to) : direction === "add" ? t.go(rupees(typed)) : t.goCut(rupees(typed))) : c.save}
          loading={pending}
          disabled={label.trim().length < 2 || typed <= ZERO}
          onPress={() => void save(() => add.mutateAsync({ ...scope, id, staffId: person.staffId, month, label: label.trim(), direction, amount, ...(fixes ? { forMonth: fixes, days: Boolean(start) } : {}) }))}
          testID="line-go"
        />
      }
    >
      <View style={styles.top}>
        <Pills onWhite value={direction} onChange={setDirection} options={(["add", "cut"] as const).map((v) => ({ value: v, label: t[v] }))} testIDPrefix="line" />
      </View>
      <Amount label={t.amount} value={amount} onChange={setAmount} big autoFocus testID="line-amount" />
      <Field label={fixes ? t.why : t.what} placeholder={fixes ? t.whyPh : t.ph} value={label} maxLength={60} onChangeText={setLabel} testID="line-label" />
      <Refusal text={error} />
    </Sheet>
  );
}

/** Keep one person out of the finalise, with a reason. */
export function HoldDraftSheet({ person, month, onClose }: { person: PayPerson; month: string; onClose: () => void }) {
  const { pending, error, answer } = useAnswer(onClose);
  const t = c.draftHold;
  return <ReasonSheet title={t.title(firstName(person.name))} sub={t.sub} placeholder={c.hold.ph} go={t.go} pending={pending} error={error} onClose={onClose} onGo={(heldReason) => answer(person.staffId, month, { heldReason })} />;
}

/** Take back more, less or nothing this month. The rest of the advance waits. */
export function AdvanceNowSheet({ draft, person, month, onClose }: { draft: DraftPerson; person: PayPerson; month: string; onClose: () => void }) {
  const { pending, error, answer } = useAnswer(onClose);
  const [amount, setAmount] = useState(() => String(paise(draft.slip?.advance) / 100n));
  const t = c.advanceNow;
  const owed = paise(draft.advanceOwed);
  const over = paise(amount) > owed;
  return (
    <Sheet
      title={t.title(monthOnly(month))}
      sub={t.sub(rupees(owed))}
      leading={face(person)}
      onClose={onClose}
      locked={pending}
      testID="advance-now"
      footer={
        <>
          <Big title={c.save} loading={pending} disabled={over || amount === ""} onPress={() => answer(person.staffId, month, { advance: wire(paise(amount)) })} testID="advance-now-go" />
          {draft.advanceTyped !== null ? <Big title={t.usual} tone="plain" disabled={pending} onPress={() => answer(person.staffId, month, { advance: null })} testID="advance-usual" /> : null}
        </>
      }
    >
      <Amount label={t.amount} value={amount} onChange={setAmount} big autoFocus error={over ? t.tooMuch(rupees(owed)) : null} help={t.help} testID="advance-now-amount" />
      <Refusal text={error} />
    </Sheet>
  );
}

/** What somebody suspended gets for this month (A14). */
export function SuspendedPaySheet({ draft, person, month, onClose }: { draft: DraftPerson; person: PayPerson; month: string; onClose: () => void }) {
  const { pending, error, answer } = useAnswer(onClose);
  const [share, setShare] = useState(draft.suspendedPay ?? "half");
  return (
    <Sheet
      title={person.name}
      sub={c.addOne.suspendedSub(monthOnly(month))}
      leading={face(person)}
      onClose={onClose}
      locked={pending}
      testID="suspended-pay"
      footer={<Big title={c.save} loading={pending} onPress={() => answer(person.staffId, month, { suspendedPay: share })} testID="suspended-go" />}
    >
      <Label text={c.person.suspendedPay} />
      <Pills onWhite value={share} onChange={setShare} options={(["full", "half", "none"] as const).map((v) => ({ value: v, label: c.addOne[v] }))} testIDPrefix="share" />
      <Refusal text={error} />
    </Sheet>
  );
}

/** Days typed by hand: worked for someone paid by the day, unpaid for everyone else (P12). */
export function DaysSheet({ draft, person, month, onClose }: { draft: DraftPerson; person: PayPerson; month: string; onClose: () => void }) {
  const { pending, error, answer } = useAnswer(onClose);
  const daily = draft.rate !== null;
  const [text, setText] = useState(draft.typedDays === null ? "" : String(draft.typedDays));
  const max = draft.maxDays ?? 31;
  const n = readHalves(text, max);
  const t = c.typeDays;
  return (
    <Sheet
      title={person.name}
      sub={daily ? c.addOne.daysSub(rupees(draft.rate!)) : t.unpaidSub(monthOnly(month))}
      leading={face(person)}
      onClose={onClose}
      locked={pending}
      testID="days-sheet"
      footer={<Big title={c.save} loading={pending} disabled={n === null} onPress={() => answer(person.staffId, month, { typedDays: n })} testID="days-go" />}
    >
      <Field
        label={daily ? t.worked : t.unpaid}
        big
        keyboardType="decimal-pad"
        value={text}
        placeholder="0"
        autoFocus
        onChangeText={setText}
        error={text && n === null ? c.changeSlip.badDays(max) : null}
        help={daily && n !== null ? c.addOne.daysTotal(rupees(payForDays(draft.rate!, n))) : null}
        testID="days-typed"
      />
      <Refusal text={error} />
    </Sheet>
  );
}

/** Corrections this month made that the next one will pay. */
export function WaitingLines({ next, people, isLocked }: { next: NonNullable<PayMonth["next"]>; people: ReadonlyMap<string, PayPerson>; isLocked: (p: PayPerson | undefined) => boolean }) {
  const { scope, can } = usePayScope();
  const remove = trpc.payroll.draft.removeLine.useMutation();
  const { pending, error, save } = useSave();
  const twins = sameNames([...new Set(next.lines.map((l) => l.staffId))].flatMap((id): PayPerson | never[] => people.get(id) ?? []));
  return (
    <>
      <Fold title={c.run.waiting(monthOnly(next.month))} sub={c.people(new Set(next.lines.map((l) => l.staffId)).size)} amount={signedRupees(sum(next.lines.map((l) => l.amount)), true)} testID="waiting-lines">
        {next.lines.map((l, i) => {
          const person = people.get(l.staffId);
          return (
            <Line
              key={l.id}
              last={i === next.lines.length - 1}
              title={person?.name ?? ""}
              sub={[person && twins.has(person.staffId) ? person.employeeCode : null, `${l.label}, ${signedRupees(l.amount, true)}`].filter(Boolean).join(" · ")}
              right={can.manage && !isLocked(person) ? <SmallButton title={c.person.remove} disabled={pending} onPress={() => void save(() => remove.mutateAsync({ ...scope, lineId: l.id }))} accessibilityLabel={`${c.person.remove} ${l.label}, ${person?.name ?? ""}`} testID="remove-line" /> : null}
            />
          );
        })}
      </Fold>
      <Refusal text={error} />
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  top: { marginTop: spacing.sm },
  options: { gap: spacing.sm, marginTop: spacing.sm },
  grey: { marginTop: spacing.sm, borderRadius: radius.lg, backgroundColor: "#F4F5F8", paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  list: { borderRadius: radius.lg, backgroundColor: "#F4F5F8", overflow: "hidden" },
  fact: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 52 },
});
