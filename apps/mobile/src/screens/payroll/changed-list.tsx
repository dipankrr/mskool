import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { useSave } from "../staff-days/data";
import { Refusal, SmallButton, monthOnly } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { byId, sameNames, usePayScope } from "./data";
import type { ChangedPay, PayMonth } from "./data";
import { ZERO, paise, rupees, signedRupees, sum } from "./logic";
import { Fold, PersonLine } from "./run-parts";
import { LineSheet } from "./run-sheets";
import { ChangeSlipSheet } from "./sheets";

const t = c.changed;

/**
 * Days that changed after a month's pay was fixed: a last day typed late, a
 * joining date put right, a holiday declared afterwards. Nothing moves by
 * itself: each row says what it was, what it comes to now, and puts it right.
 * One row until it is opened, so it never pushes the people off the page.
 */
export function ChangedList({ data }: { data: PayMonth }) {
  const { scope, can, isLocked } = usePayScope();
  const again = trpc.payroll.draft.finalisePerson.useMutation();
  const { pending, error, save } = useSave();
  const [open, setOpen] = useState<ChangedPay | null>(null);
  const people = byId(data.people);
  const twins = sameNames(data.people);
  const rows = data.changed.filter((x) => people.has(x.staffId));
  if (!rows.length) return null;
  // A final month takes its corrections on the one after it.
  const lineMonth = data.added ? data.next?.month : data.month;
  const gap = (x: ChangedPay) => (paise(x.amount) < ZERO ? -paise(x.amount) : paise(x.amount));
  const person = open ? people.get(open.staffId) : undefined;
  const slip = open?.fix === "slip" ? data.slips.find((s) => s.id === open.slipId) : undefined;
  const reason = open ? t.reason(monthOnly(open.month)) : "";

  const count = new Set(rows.map((x) => x.staffId)).size;

  const button = (x: ChangedPay) => {
    // The month's own page adds them, asking for their days if it needs to.
    if (x.fix === "missed") return <SmallButton title={t.open(monthOnly(x.month))} onPress={() => router.push({ pathname: "/payroll", params: { month: x.month } })} testID="changed-open" />;
    if (x.fix === "settle" || (x.fix === "line" && !lineMonth) || isLocked(people.get(x.staffId)) || !(x.fix === "again" ? can.pay : can.manage)) return undefined;
    const title = x.fix === "line" ? (paise(x.amount) < ZERO ? t.cut(rupees(gap(x))) : t.add(rupees(gap(x)))) : x.fix === "again" ? t.again : t.makeIt(rupees(x.now));
    const press = () => (x.fix === "again" ? void save(() => again.mutateAsync({ ...scope, staffId: x.staffId, month: x.month, again: true })) : setOpen(x));
    return <SmallButton title={title} disabled={pending} onPress={press} testID="changed-fix" />;
  };

  return (
    <>
      <Fold title={t.title} sub={rows.every((x) => x.fix === "settle") ? t.settleSub(count) : c.people(count)} amount={signedRupees(sum(rows.map((x) => x.amount)), true)} testID="changed-days">
        {rows.map((x, i) => {
          const who = people.get(x.staffId)!;
          const fix = button(x);
          return (
            <View key={`${x.staffId} ${x.month}`} style={i === rows.length - 1 ? null : styles.ruled}>
              <PersonLine
                last
                person={who}
                under={[x.fix === "missed" ? t.missed(monthOnly(x.month), rupees(x.now)) : t.was(monthOnly(x.month), rupees(x.was), rupees(x.now)), x.fix === "settle" ? t.settle(rupees(gap(x))) : null, twins.has(x.staffId) ? who.employeeCode : null].filter(Boolean).join(" ")}
                tone={colors.tone.caution.fg}
                testID={`changed-${who.employeeCode}`}
              />
              {/* Under the words, not beside them: both hold amounts, and a small phone has no room for the two. */}
              {fix ? <View style={styles.act}>{fix}</View> : null}
            </View>
          );
        })}
      </Fold>
      <Refusal text={error} />
      {open?.fix === "line" && person && lineMonth ? (
        <LineSheet person={person} month={lineMonth} fixes={open.month} start={{ label: reason, direction: paise(open.amount) < ZERO ? "cut" : "add", amount: gap(open) }} onClose={() => setOpen(null)} />
      ) : null}
      {open && slip && person ? <ChangeSlipSheet slip={slip} person={person} start={{ amount: paise(slip.net) + paise(open.amount), reason }} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  ruled: { borderBottomWidth: 1, borderBottomColor: colors.hairline },
  /** Starts where the name does. */
  act: { flexDirection: "row", paddingLeft: 64, paddingRight: spacing.md, paddingBottom: spacing.md },
});
