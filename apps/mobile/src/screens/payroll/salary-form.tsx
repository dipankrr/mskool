import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useDebounced } from "../../hooks/use-debounced";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { dayShort, useSave } from "../staff-days/data";
import { Big, CardBox, DateBox, Field, Hint, Label, Pills, Refusal, SmallButton, Strip, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { monthAndYear, usePayScope } from "./data";
import type { PersonPage, SalaryPreview, SalaryRow } from "./data";
import { ZERO, paise, rupees, shiftMonth, signedRupees, sum, toDigits } from "./logic";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { Amount } from "./sheets";

const t = c.salary;
const longDay = (iso: string) => `${dayShort(iso)} ${iso.slice(0, 4)}`;

/** A first salary, or a raise with a start date. Old months are never rewritten (frames 37 and 38). */
export function SalaryFormScreen() {
  return <PayrollReady title={c.salaries.title}>{(info) => <Loader info={info} />}</PayrollReady>;
}

function Loader({ info }: { info: PayReady }) {
  const { scope, can, isLocked } = usePayScope();
  const { staffId, month } = useLocalSearchParams<{ staffId: string; month?: string }>();
  const page = trpc.payroll.person.useQuery({ ...scope, staffId });
  if (page.data && can.manage && !isLocked(page.data.person)) return <Form info={info} page={page.data} month={month} />;
  return (
    <ScreenFrame title={page.data?.person.name ?? c.salaries.title} titleInTopRow compactTitle backAccessibilityLabel={c.back}>
      {page.data ? <EmptyState icon="lock" title={c.slip.own} /> : page.error ? <ErrorCard cause={page.error} onRetry={() => void page.refetch()} /> : <Skeleton height={320} />}
    </ScreenFrame>
  );
}

function Form({ info, page, month }: { info: PayReady; page: PersonPage; /** The draft waiting on a first salary. */ month?: string }) {
  const { scope } = usePayScope();
  const { person, salaries } = page;
  const current = salaries.find((s) => s.effectiveFrom <= info.today) ?? salaries[0] ?? null;
  const set = trpc.payroll.setSalary.useMutation();
  const { pending, error, save } = useSave(() => router.back());
  const [kind, setKind] = useState<SalaryRow["payKind"]>(current?.payKind ?? "monthly");
  const [amount, setAmount] = useState(toDigits(current?.amount));
  const [cuts, setCuts] = useState({ pf: toDigits(current?.pf), esi: toDigits(current?.esi), professionalTax: toDigits(current?.professionalTax), tds: toDigits(current?.tds) });
  const [more, setMore] = useState(Boolean(cuts.esi || cuts.tds));
  // A raise usually starts with the month that isn't added yet. A first salary
  // starts with the month they are waiting on, so they join it.
  const full = info.settings.way === "full" || info.settings.nextWay?.way === "full";
  const first = month ?? (info.nextMonth.way === "full" ? info.nextMonth.month : info.latestMonth ? (current ? shiftMonth(info.latestMonth, 1) : info.latestMonth) : info.today.slice(0, 7));
  const start = `${first}-01`;
  const [from, setFrom] = useState(!current && person.joinedOn && person.joinedOn > start ? person.joinedOn : start);
  const [note, setNote] = useState("");

  const cut = sum(Object.values(cuts));
  const tooMuch = kind === "monthly" && paise(amount) > ZERO && cut > paise(amount);
  const gap = current && current.payKind === kind && kind !== "none" && paise(amount) > ZERO ? paise(amount) - paise(current.amount) : ZERO;
  const quick = current ? [start, `${shiftMonth(first, 1)}-01`] : [];
  const keeps = current && info.latestMonth && from.slice(0, 7) <= info.latestMonth ? info.latestMonth : current ? shiftMonth(from.slice(0, 7), -1) : null;
  const daily = kind === "daily";
  const ready = !tooMuch && (kind === "none" || paise(amount) > ZERO);
  const terms = {
    staffId: person.staffId,
    payKind: kind,
    amount: kind === "none" ? "0" : amount,
    pf: (kind !== "none" && cuts.pf) || "0",
    esi: (kind !== "none" && cuts.esi) || "0",
    professionalTax: (kind !== "none" && cuts.professionalTax) || "0",
    tds: (kind !== "none" && cuts.tds) || "0",
    effectiveFrom: from,
  };
  // What it does to a draft, and what a finalised month would still owe. Asked once typing stops.
  const now = JSON.stringify(terms);
  const asked = useDebounced(now, 500);
  const preview = trpc.payroll.salaryPreview.useQuery({ ...scope, ...(JSON.parse(asked) as typeof terms) }, { enabled: full && ready && asked === now, placeholderData: (was) => was });

  const cutBox = (key: keyof typeof cuts) => (
    <Amount key={key} style={styles.grow} label={c.slip[key]} value={cuts[key]} placeholder={c.setup.none} onChange={(v) => setCuts((x) => ({ ...x, [key]: v }))} testID={`cut-${key}`} />
  );
  return (
    <ScreenFrame
      title={person.name}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footer={
        <Big
          title={t.save}
          loading={pending}
          disabled={!ready}
          onPress={() => void save(() => set.mutateAsync({ ...scope, ...terms, note: note.trim() || undefined }))}
          testID="salary-save"
        />
      }
    >
      {current && current.payKind !== "none" ? (
        <CardBox style={styles.now}>
          <ThemedText variant="meta">{t.now}</ThemedText>
          <ThemedText variant="name">{`${rupees(current.amount)} ${current.payKind === "daily" ? c.salaries.aDay : c.salaries.aMonth}`}</ThemedText>
        </CardBox>
      ) : null}
      <View style={current ? styles.gap : null}>
        <Pills value={kind} onChange={setKind} scroll options={(["monthly", "daily", "none"] as const).map((v) => ({ value: v, label: t.kinds[v] }))} testIDPrefix="kind" />
      </View>
      {kind === "none" ? (
        <Hint>{t.noneNote}</Hint>
      ) : (
        <>
          <Amount label={daily ? t.amountDaily : current ? t.amountMonthlyNew : t.amountMonthly} value={amount} onChange={setAmount} big autoFocus={!current} testID="salary-amount" />
          {gap !== ZERO ? (
            <ThemedText variant="meta" style={styles.gapLine}>
              <ThemedText variant="caption" color={gap > ZERO ? colors.accentDeep : colors.tone.critical.fg}>
                {gap > ZERO ? t.more(rupees(gap)) : t.less(rupees(-gap))}
              </ThemedText>
              {` ${daily ? c.salaries.aDay : c.salaries.aMonth}`}
            </ThemedText>
          ) : null}
        </>
      )}
      {quick.length ? (
        <>
          <Label text={t.from} />
          <Pills value={quick.includes(from) ? from : null} onChange={setFrom} options={quick.map((d) => ({ value: d, label: dayShort(d) }))} testIDPrefix="from" />
        </>
      ) : null}
      <View style={styles.row}>
        <DateBox label={quick.length ? t.otherDate : t.from} value={from} text={longDay(from)} onChange={setFrom} testID="salary-from" />
      </View>
      {full && ready && preview.data ? <Preview preview={preview.data} /> : null}
      {kind === "none" ? null : (
        <>
          <Label text={t.off} right={c.optional} />
          <View style={styles.row}>
            {cutBox("pf")}
            {cutBox("professionalTax")}
          </View>
          {more ? (
            <View style={styles.row}>
              {cutBox("esi")}
              {cutBox("tds")}
            </View>
          ) : (
            <View style={styles.more}>
              <SmallButton title={t.offMore} icon="add" onPress={() => setMore(true)} testID="more-cuts" />
            </View>
          )}
          {tooMuch ? <Refusal text={t.offBig} /> : <Hint>{t.offNote}</Hint>}
        </>
      )}
      <Field label={t.note} right={c.optional} placeholder={t.notePh} value={note} maxLength={255} onChangeText={setNote} testID="salary-note" />
      {!full && keeps ? <Strip tone="neutral" icon="history" text={t.keeps(monthAndYear(keeps))} /> : null}
      <Refusal text={error} />
    </ScreenFrame>
  );
}

/** What saving would change, before it is saved: the draft's new pay, and what final months still owe. */
function Preview({ preview }: { preview: SalaryPreview }) {
  const { draft, arrears } = preview;
  const p = t;
  const month = draft ? monthOnly(draft.month) : "";
  const line = !draft ? null : draft.after === null || draft.before === draft.after ? p.previewSame(month) : draft.before === null ? p.previewFirst(month, rupees(draft.after)) : p.preview(month, rupees(draft.before), rupees(draft.after));
  const text = [line, arrears ? p.previewArrears(signedRupees(arrears.amount), monthOnly(arrears.month)) : null].filter(Boolean).join(" ");
  return text ? (
    <View style={styles.preview}>
      <Strip tone="neutral" icon="history" text={text} testID="salary-preview" />
    </View>
  ) : null;
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  now: { padding: spacing.lg },
  gap: { marginTop: spacing.md },
  preview: { marginTop: spacing.sm },
  gapLine: { marginTop: spacing.xs, marginLeft: spacing.xs },
  row: { flexDirection: "row", gap: spacing.sm },
  more: { alignItems: "flex-start", marginTop: spacing.md },
});
