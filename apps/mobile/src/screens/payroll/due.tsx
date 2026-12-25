import { Fragment, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { firstName, useSave, usePull } from "../staff-days/data";
import { Big, CardBox, Face, GROUP_HUE, Hint, Line, Refusal, Section, Sheet, SmallButton, Strip, Tile } from "../staff-days/ui";
import { areaCopy as a } from "./area-copy";
import { payrollCopy as c } from "./copy";
import { byId, dueTarget, groupOf, monthAndYear, sameNames, underName, usePayScope } from "./data";
import type { PayDue, PayPerson } from "./data";
import { ZERO, paise, rupees, sum } from "./logic";
import { openSlip } from "./month";
import { MoneyEnd, Amount, Under, perPerson } from "./parts";
import { PayrollReady } from "./ready";
import type { PayReady } from "./ready";
import { PaySheet, ReasonSheet } from "./sheets";

const t = c.due;

/** What the school still owes from earlier months (frames 50 to 52). Never added to the next slip. */
export function SalaryDueScreen() {
  return <PayrollReady title={t.title}>{(info) => <Due info={info} />}</PayrollReady>;
}

const dueName = (d: PayDue) => (d.month ? monthAndYear(d.month) : t.before);
/** What else to know about it. "On hold" is said at the right of the row. */
const dueMore = (d: PayDue) => (paise(d.paid) > ZERO ? t.paidSoFar(rupees(d.paid)) : d.kind === "opening" && !d.held ? d.note : null);

function Due({ info }: { info: PayReady }) {
  const { scope, can, isLocked } = usePayScope();
  const page = trpc.payroll.dues.useQuery(scope);
  const pull = usePull(page.refetch);
  const [open, setOpen] = useState<{ kind: "one" | "all" | "close"; due: PayDue } | null>(null);
  const dues = page.data?.dues ?? [];
  const people = byId(page.data?.people ?? []);
  const groups = perPerson(dues);
  const twins = sameNames(groups.flatMap((g): PayPerson | never[] => people.get(g.staffId) ?? []));
  const held = sum(dues.filter((d) => d.held).map((d) => d.left));
  const total = sum(dues.map((d) => d.left));
  const owe = page.data ? paise(page.data.advancesOwed) : ZERO;
  const person = open ? people.get(open.due.staffId) : undefined;
  const others = open ? dues.filter((d) => d.staffId === open.due.staffId && !d.held) : [];

  return (
    <ScreenFrame
      title={t.title}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      action={can.manage ? { label: t.add, icon: "add", iconOnly: true, onPress: () => router.push("/payroll/old-due"), testID: "add-old-due" } : undefined}
      {...pull}
    >
      {!page.data ? (
        page.error ? (
          <ErrorCard cause={page.error} onRetry={() => void page.refetch()} />
        ) : (
          <View style={styles.loading}>
            <Skeleton height={170} />
            <Skeleton height={280} />
          </View>
        )
      ) : (
        <>
          {dues.length ? (
            <>
              <Amount
                tone="due"
                label={a.dueSum}
                value={rupees(total)}
                sub={a.dueSub(groups.length)}
                rows={
                  held > ZERO
                    ? [
                        { key: "now", value: rupees(total - held), label: t.now },
                        { key: "held", value: rupees(held), label: t.held },
                      ]
                    : []
                }
                testID="due-total"
              />
              <Section title={t.pay} right={t.oldest}>
                <CardBox>
                  {groups.map((g, n) => {
                    const p = people.get(g.staffId);
                    const many = g.rows.length > 1;
                    // What is on hold can't be paid, so the total is a button only when all of it can.
                    const payAll = can.pay && !g.rows.some((d) => d.held);
                    const under = p ? underName(p, twins.has(p.staffId)) : null;
                    const face = <Face name={p?.name ?? "?"} group={p ? groupOf(p) : "office"} />;
                    return (
                      <Fragment key={g.staffId}>
                        {many ? (
                          <Line
                            leading={face}
                            title={p?.name ?? ""}
                            sub={under}
                            right={<MoneyEnd amount={rupees(sum(g.rows.map((d) => d.left)))} word={payAll ? t.payEach : null} tone={colors.accentDeep} />}
                            onPress={payAll ? () => setOpen({ kind: "all", due: g.rows[0]! }) : undefined}
                            testID={`due-all-${p?.employeeCode}`}
                          />
                        ) : null}
                        {g.rows.map((d, i) => (
                          <Line
                            key={d.id}
                            last={n === groups.length - 1 && i === g.rows.length - 1}
                            leading={many ? <Under /> : face}
                            title={many ? dueName(d) : (p?.name ?? "")}
                            sub={many ? dueMore(d) : [under, dueName(d), dueMore(d)].filter(Boolean).join(" · ")}
                            right={<MoneyEnd amount={rupees(d.left)} word={d.held ? c.status.held : can.pay ? t.payOne : null} tone={d.held ? colors.muted : colors.accentDeep} />}
                            onPress={() => setOpen({ kind: "one", due: d })}
                            testID={`due-${p?.employeeCode}`}
                          />
                        ))}
                      </Fragment>
                    );
                  })}
                </CardBox>
              </Section>
            </>
          ) : (
            <EmptyState icon="checkCircle" title={t.emptyTitle} message={t.emptySub} />
          )}
          {owe > ZERO ? (
            <Section title={t.other}>
              <CardBox>
                <Line last leading={<Tile icon="fees" hue={GROUP_HUE.office} />} title={t.owe} sub={t.oweSub} right={<MoneyEnd amount={rupees(owe)} />} onPress={() => router.push("/payroll/advances")} testID="due-advances" />
              </CardBox>
              <Hint>{t.never}</Hint>
            </Section>
          ) : null}
        </>
      )}

      {open && person && open.kind !== "close" ? (
        can.pay && !open.due.held ? (
          <PaySheet
            // A fresh sheet when the targets change, so its amount starts right.
            key={open.kind}
            person={person}
            today={info.today}
            sub={open.kind === "all" ? undefined : dueName(open.due)}
            targets={(open.kind === "all" ? others : [open.due]).map((d) => dueTarget(d, person.name))}
            facts={open.kind === "one" && paise(open.due.paid) > ZERO ? [{ label: dueName(open.due), value: rupees(open.due.amount) }, { label: c.status.paid, value: `−${rupees(open.due.paid)}` }] : undefined}
            extra={
              <View style={styles.acts}>
                {open.kind === "one" && others.length > 1 ? <SmallButton title={t.payAll(rupees(sum(others.map((d) => d.left))))} onPress={() => setOpen({ kind: "all", due: open.due })} testID="due-pay-all" /> : null}
                {open.kind === "one" ? <DueActs due={open.due} canManage={can.manage && !isLocked(person)} onClose={() => setOpen(null)} onCloseIt={() => setOpen({ kind: "close", due: open.due })} /> : null}
              </View>
            }
            onClose={() => setOpen(null)}
          />
        ) : (
          <QuietSheet due={open.due} person={person} canManage={can.manage && !isLocked(person)} onClose={() => setOpen(null)} onCloseIt={() => setOpen({ kind: "close", due: open.due })} />
        )
      ) : null}
      {open?.kind === "close" && person ? <CloseOldSheet due={open.due} name={person.name} onClose={() => setOpen(null)} /> : null}
    </ScreenFrame>
  );
}

/** What else can be done about one due: its slip, or fixing an old amount that was typed. */
function DueActs({ due, canManage, onClose, onCloseIt }: { due: PayDue; canManage: boolean; onClose: () => void; onCloseIt: () => void }) {
  if (due.kind === "month")
    return (
      <SmallButton
        title={t.seeSlip}
        onPress={() => {
          onClose();
          openSlip(due.staffId, due.month!);
        }}
        testID="due-slip"
      />
    );
  if (!canManage) return null;
  return (
    <>
      {paise(due.paid) === ZERO ? (
        <SmallButton
          title={t.change}
          onPress={() => {
            onClose();
            router.push({ pathname: "/payroll/old-due", params: { id: due.id } });
          }}
          testID="due-change"
        />
      ) : null}
      <SmallButton title={t.closeIt} onPress={onCloseIt} testID="due-close" />
    </>
  );
}

/** Someone on hold, or a reader who can't record payments: the facts, and the one way on. */
function QuietSheet({ due, person, canManage, onClose, onCloseIt }: { due: PayDue; person: PayPerson; canManage: boolean; onClose: () => void; onCloseIt: () => void }) {
  const { scope } = usePayScope();
  const hold = trpc.payroll.holdSlip.useMutation();
  const { pending, error, save } = useSave(onClose);
  return (
    <Sheet
      title={person.name}
      sub={`${dueName(due)}, ${rupees(due.left)}`}
      leading={<Face name={person.name} group={groupOf(person)} size={46} />}
      onClose={onClose}
      locked={pending}
      testID="due-quiet"
      footer={due.held && canManage ? <Big title={c.slip.release} loading={pending} onPress={() => void save(() => hold.mutateAsync({ ...scope, slipId: due.id, reason: null }))} testID="due-release" /> : undefined}
    >
      {due.held ? <Strip tone="neutral" icon="lock" text={c.slip.held(due.note ?? "")} /> : null}
      <View style={styles.acts}>
        <DueActs due={due} canManage={canManage} onClose={onClose} onCloseIt={onCloseIt} />
      </View>
      <Refusal text={error} />
    </Sheet>
  );
}

function CloseOldSheet({ due, name, onClose }: { due: PayDue; name: string; onClose: () => void }) {
  const { scope } = usePayScope();
  const close = trpc.payroll.oldDue.close.useMutation();
  const { pending, error, save } = useSave(onClose);
  return <ReasonSheet title={t.closeTitle(firstName(name))} sub={t.closeSub(rupees(due.left))} placeholder={t.closePh} go={t.closeGo} danger pending={pending} error={error} onClose={onClose} onGo={(reason) => void save(() => close.mutateAsync({ ...scope, openingDueId: due.id, reason }))} />;
}

const styles = StyleSheet.create({
  loading: { gap: spacing.md },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.lg },
});
