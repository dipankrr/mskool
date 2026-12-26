import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";

import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { newId } from "../../lib/new-id";
import { trpc } from "../../lib/trpc";
import { useSave } from "../staff-days/data";
import { Big, Field, Refusal, Strip } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { usePayScope } from "./data";
import type { PayDue, PayPerson } from "./data";
import { ZERO, paise, toDigits } from "./logic";
import { WhoBox } from "./who-box";
import { PayrollReady } from "./ready";
import { Amount } from "./sheets";

const t = c.due;

/** Owed from before mskool (frame 53): one amount and a note. */
export function OldDueScreen() {
  return <PayrollReady title={t.addTitle}>{() => <Loader />}</PayrollReady>;
}

function Loader() {
  const { scope } = usePayScope();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const page = trpc.payroll.dues.useQuery(scope);
  const salaries = trpc.payroll.salaries.useQuery(scope, { enabled: !id });
  const due = id ? page.data?.dues.find((d) => d.id === id) : undefined;
  const people = id ? page.data?.people : salaries.data?.people;
  const error = id ? page.error : salaries.error;
  if (people && (!id || due)) return <Form key={id ?? "new"} due={due} people={people} />;
  return (
    <ScreenFrame title={t.addTitle} titleInTopRow compactTitle backAccessibilityLabel={c.back}>
      {error ? <ErrorCard cause={error} onRetry={() => void (id ? page : salaries).refetch()} /> : <Skeleton height={260} />}
    </ScreenFrame>
  );
}

function Form({ due, people }: { due?: PayDue; people: readonly PayPerson[] }) {
  const { scope, isLocked } = usePayScope();
  const add = trpc.payroll.oldDue.add.useMutation();
  const change = trpc.payroll.oldDue.change.useMutation();
  const { pending, error, save } = useSave(() => router.back());
  const [id] = useState(() => newId());
  const [staffId, setStaffId] = useState<string | null>(due?.staffId ?? null);
  const [amount, setAmount] = useState(toDigits(due?.amount));
  const [note, setNote] = useState(due?.note ?? "");
  const words = note.trim() || undefined;
  return (
    <ScreenFrame
      title={t.addTitle}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={c.back}
      footer={
        <Big
          title={c.save}
          loading={pending}
          disabled={!staffId || paise(amount) <= ZERO}
          onPress={() => void save(async () => void (due ? await change.mutateAsync({ ...scope, openingDueId: due.id, amount, note: words }) : await add.mutateAsync({ ...scope, id, staffId: staffId!, amount, note: words })))}
          testID="old-due-save"
        />
      }
    >
      <WhoBox people={due ? people : people.filter((p) => !isLocked(p))} staffId={staffId} onPick={due ? undefined : setStaffId} />
      <Amount label={t.amount} value={amount} onChange={setAmount} big testID="old-due-amount" />
      <Field label={t.for} right={c.optional} placeholder={t.forPh} value={note} maxLength={255} onChangeText={setNote} testID="old-due-note" />
      <Strip tone="neutral" icon="history" text={t.note} />
      <Refusal text={error} />
    </ScreenFrame>
  );
}
