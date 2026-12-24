"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Check, Pick, Text, type Option } from "@/features/students/profile/fields";
import { isConflict } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { compareMoney, isMoneyString, subtractMoney } from "@/lib/money";

import { feesCopy } from "../copy";
import { MODE_LABEL, rupees } from "../format";
import { Seg } from "../ui";
import { dueName, waivedOn, type Concession, type Due, type Payment, type Summary, useStudentFeeWrites } from "./use-student-fees";

const c = feesCopy.dialogs;
const w = feesCopy.common;

export type DialogState =
  | { kind: "waive"; due: Due }
  | { kind: "unwaive"; due: Due }
  | { kind: "cancel"; due: Due }
  | { kind: "restore"; due: Due }
  | { kind: "payment"; action: "clear" | "bounce" | "reverse" | "cancel"; payment: Payment }
  | { kind: "refund"; payment: Payment }
  | { kind: "concession" }
  | { kind: "withdraw"; concession: Concession; label: string }
  | { kind: "charge" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "newStudent" }
  | { kind: "assign" }
  | { kind: "movePlan" };

/** A dialog with a title, a line of what happens, optional fields and two buttons. */
export function Shell({
  title,
  body,
  children,
  confirm,
  pending,
  danger,
  disabled,
  wide,
  onClose,
  onSubmit,
}: {
  title: string;
  body?: ReactNode;
  children?: ReactNode;
  confirm: string;
  pending: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** For a dialog that lists amounts. */
  wide?: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => (!open && !pending ? onClose() : undefined)}>
      <DialogContent className={wide ? "sm:max-w-xl" : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {body ? <DialogDescription>{body}</DialogDescription> : null}
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              {/^cancel/i.test(confirm) ? w.keep : w.cancel}
            </Button>
            <Button type="submit" variant={danger ? "destructive" : "default"} disabled={pending || disabled}>
              {pending ? <Spinner /> : null}
              {confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const CONCESSION_TYPES = Object.entries(feesCopy.student.concessions.types).map(([value, label]) => ({ value, label }));
const COUNTER_MODES: Option[] = [
  { value: "cash", label: MODE_LABEL.cash! },
  { value: "upi", label: MODE_LABEL.upi! },
  { value: "card", label: MODE_LABEL.card! },
  { value: "neft_rtgs", label: MODE_LABEL.neft_rtgs! },
];
const REFUND_MODES: Option[] = [
  { value: "cash", label: MODE_LABEL.cash! },
  { value: "upi", label: MODE_LABEL.upi! },
  { value: "neft_rtgs", label: MODE_LABEL.neft_rtgs! },
  { value: "cheque", label: MODE_LABEL.cheque! },
];

export function StudentFeeDialog({
  state,
  data,
  yearId,
  sessionStart,
  onClose,
}: {
  state: Exclude<DialogState, { kind: "movePlan" }>;
  data: Summary;
  yearId: string;
  sessionStart: string;
  onClose: () => void;
}) {
  const writes = useStudentFeeWrites();
  const scope = writes.scope();
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayIso());
  const [mode, setMode] = useState("cash");
  const [ref, setRef] = useState("");
  const [kind, setKind] = useState("sibling_discount");
  const [calc, setCalc] = useState<"percentage" | "flat">("percentage");
  const [head, setHead] = useState("");
  const [from, setFrom] = useState(sessionStart || todayIso());
  const [to, setTo] = useState("");
  const [paidNow, setPaidNow] = useState(false);
  const [flag, setFlag] = useState(data.feeRecord?.isNewStudent ?? false);
  const [plan, setPlan] = useState(data.structureChoices[0]?.id ?? "");
  // One for this dialog, so pressing again after a lost reply finds the first charge.
  const [attempt] = useState(() => crypto.randomUUID());

  /**
   * Runs a write; on success says so, refreshes the page's reads and closes. The
   * write itself shows what went wrong. `oncePer`: a refusal here means the money
   * already moved, so close on the fresh figures instead of inviting another press.
   */
  const run = async (work: () => Promise<string>, oncePer = false) => {
    setBusy(true);
    try {
      const message = await work();
      toast.success(message);
      await writes.refresh();
      onClose();
    } catch (error) {
      if (isConflict(error)) {
        await writes.refresh();
        if (oncePer) onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  const reasonField = (label: string = w.reasonLabel) => (
    <Text id="fee-reason" label={label} value={text} onChange={setText} maxLength={255} hint={w.reasonHint} />
  );
  const reason = text.trim();
  const record = data.feeRecord;

  switch (state.kind) {
    case "waive": {
      const left = subtractMoney(state.due.netAmount, state.due.paidAmount);
      return (
        <Shell
          title={c.waive.title}
          body={c.waive.body(dueName(state.due), rupees(left))}
          confirm={c.waive.confirm}
          danger
          pending={busy}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await writes.waive.mutateAsync({ ...scope, id: state.due.id });
              return c.waive.done;
            })
          }
        />
      );
    }
    case "cancel":
      return (
        <Shell
          title={c.cancel.title}
          body={c.cancel.body(dueName(state.due))}
          confirm={c.cancel.confirm}
          danger
          pending={busy}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await writes.cancelDue.mutateAsync({ ...scope, id: state.due.id });
              return c.cancel.done;
            })
          }
        />
      );
    case "unwaive":
      return (
        <Shell
          title={c.unwaive.title}
          body={c.unwaive.body(dueName(state.due), rupees(waivedOn(state.due)))}
          confirm={c.unwaive.confirm}
          pending={busy}
          disabled={reason.length < 3}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await writes.undoWaive.mutateAsync({ ...scope, id: state.due.id, note: reason });
              return c.unwaive.done;
            })
          }
        >
          {reasonField(c.unwaive.note)}
        </Shell>
      );
    case "restore":
      return (
        <Shell
          title={c.restore.title}
          body={c.restore.body(dueName(state.due))}
          confirm={c.restore.confirm}
          pending={busy}
          disabled={reason.length < 3}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await writes.restore.mutateAsync({ ...scope, id: state.due.id, note: reason });
              return c.restore.done;
            })
          }
        >
          {reasonField(c.restore.note)}
        </Shell>
      );
    case "payment": {
      const words = c.payment[state.action];
      const mutation = {
        clear: writes.clear,
        bounce: writes.bounce,
        reverse: writes.reverse,
        cancel: writes.cancelPayment,
      }[state.action];
      return (
        <Shell
          title={words.title}
          body={words.body(state.payment.receiptNumber)}
          confirm={words.confirm}
          danger={state.action !== "clear"}
          pending={busy}
          disabled={reason.length < 1}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await mutation.mutateAsync({ ...scope, id: state.payment.id, reason });
              return words.done;
            })
          }
        >
          {reasonField()}
        </Shell>
      );
    }
    case "refund": {
      const max = subtractMoney(state.payment.totalAmount ?? state.payment.amount, state.payment.refundedAmount);
      const valid = isMoneyString(amount) && compareMoney(amount, "0") > 0;
      const over = valid && compareMoney(amount, max) > 0;
      return (
        <Shell
          title={c.refund.title}
          body={c.refund.body(state.payment.receiptNumber, rupees(max))}
          confirm={c.refund.confirm}
          danger
          pending={busy}
          disabled={!valid || over || reason.length < 1}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await writes.refund.mutateAsync({
                ...scope,
                data: {
                  originalPaymentId: state.payment.id,
                  refundAmount: amount,
                  refundDate: date,
                  refundMode: mode as "cash",
                  transactionReference: ref.trim() || null,
                  reason,
                  // As this dialog opened: if more has gone back since, the server refuses.
                  alreadyRefunded: state.payment.refundedAmount,
                },
              });
              return c.refund.done(rupees(amount));
            }, true)
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Text
              id="refund-amount"
              label={c.refund.amount}
              value={amount}
              onChange={setAmount}
              inputMode="numeric"
              placeholder={rupees(max).replace("₹", "")}
              hint={over ? c.refund.tooMuch(rupees(max)) : undefined}
            />
            <Text id="refund-date" type="date" label={c.refund.date} value={date} onChange={setDate} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Pick id="refund-mode" label={c.refund.mode} value={mode} options={REFUND_MODES} placeholder="" onChange={setMode} />
            <Text id="refund-ref" label={c.refund.ref} value={ref} onChange={setRef} maxLength={150} />
          </div>
          {reasonField()}
        </Shell>
      );
    }
    case "concession": {
      const valid = isMoneyString(amount) && compareMoney(amount, "0") > 0;
      const badPercent = calc === "percentage" && valid && compareMoney(amount, "100") > 0;
      const heads: Option[] = [
        { value: "", label: c.concession.allFees },
        ...[...new Map(data.dues.map((due) => [due.feeHeadId, due.feeHeadName])).entries()].map(([value, label]) => ({ value, label })),
      ];
      return (
        <Shell
          title={c.concession.title}
          confirm={c.concession.confirm}
          pending={busy}
          disabled={!record || !valid || badPercent}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              const result = await writes.addConcession.mutateAsync({
                ...scope,
                id: record!.id,
                data: {
                  concessionType: kind as "other",
                  calculationType: calc,
                  value: amount,
                  feeHeadId: head || null,
                  reason: reason || null,
                  validFrom: from,
                  validTo: to || null,
                },
              });
              return c.concession.done(rupees(result.concessionAmount));
            })
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Pick id="conc-kind" label={c.concession.type} value={kind} options={CONCESSION_TYPES} placeholder="" onChange={setKind} />
            <Pick id="conc-head" label={c.concession.fee} value={head} options={heads} placeholder={c.concession.allFees} onChange={setHead} />
          </div>
          <div className="grid grid-cols-[auto_1fr] items-end gap-3">
            <Seg
              label={c.concession.how}
              value={calc}
              onChange={setCalc}
              options={[
                { value: "percentage", label: c.concession.percent },
                { value: "flat", label: c.concession.flat },
              ]}
            />
            <Text
              id="conc-value"
              label={c.concession.value}
              value={amount}
              onChange={setAmount}
              inputMode="numeric"
              placeholder={calc === "percentage" ? "10" : "500"}
              hint={badPercent ? c.concession.badPercent : undefined}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Text id="conc-from" type="date" label={c.concession.from} value={from} onChange={setFrom} />
            <Text id="conc-to" type="date" label={c.concession.to} value={to} onChange={setTo} hint={c.concession.toHint} />
          </div>
          {reasonField()}
        </Shell>
      );
    }
    case "withdraw":
      return (
        <Shell
          title={c.withdraw.title}
          body={c.withdraw.body(state.label)}
          confirm={c.withdraw.confirm}
          danger
          pending={busy}
          disabled={reason.length < 1}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await writes.voidConcession.mutateAsync({ ...scope, id: state.concession.id, data: { reason } });
              return c.withdraw.done;
            })
          }
        >
          {reasonField()}
        </Shell>
      );
    case "charge": {
      const valid = isMoneyString(amount) && compareMoney(amount, "0") > 0;
      return (
        <Shell
          title={c.charge.title}
          confirm={paidNow ? c.charge.confirmPaid : c.charge.confirm}
          pending={busy}
          disabled={!valid || text.trim().length < 1}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              const result = await writes.addOneOff.mutateAsync({
                ...scope,
                data: {
                  studentId: data.student.id,
                  academicYearId: yearId,
                  description: text.trim(),
                  amount,
                  dueDate: date,
                  clientReference: attempt,
                  paid: paidNow
                    ? {
                        paymentMode: mode as "cash",
                        paymentDate: todayIso(),
                        transactionReference: ref.trim() || null,
                        clientReference: attempt,
                      }
                    : undefined,
                },
              });
              return result.payment ? c.charge.donePaid(result.payment.receiptNumber) : c.charge.done;
            }, true)
          }
        >
          <Text id="charge-what" label={c.charge.what} value={text} onChange={setText} maxLength={150} hint={c.charge.whatHint} />
          <div className="grid grid-cols-2 gap-3">
            <Text id="charge-amount" label={c.charge.amount} value={amount} onChange={setAmount} inputMode="numeric" placeholder="250" />
            <Text id="charge-due" type="date" label={c.charge.due} value={date} onChange={setDate} />
          </div>
          <Check id="charge-paid" label={c.charge.paidNow} checked={paidNow} onChange={setPaidNow} />
          {paidNow ? (
            <div className="grid grid-cols-2 gap-3">
              <Pick id="charge-mode" label={c.charge.mode} value={mode} options={COUNTER_MODES} placeholder="" onChange={setMode} />
              {mode !== "cash" ? <Text id="charge-ref" label={c.refund.ref} value={ref} onChange={setRef} maxLength={150} /> : null}
            </div>
          ) : null}
        </Shell>
      );
    }
    case "pause":
    case "resume": {
      const words = state.kind === "pause" ? c.pause : c.resume;
      return (
        <Shell
          title={words.title}
          body={words.body}
          confirm={words.confirm}
          pending={busy}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await writes.setStatus.mutateAsync({ ...scope, id: record!.id, status: state.kind === "pause" ? "suspended" : "active" });
              return words.done;
            })
          }
        />
      );
    }
    case "newStudent":
      return (
        <Shell
          title={c.newStudent.title}
          body={flag ? c.newStudent.on : c.newStudent.off}
          confirm={c.newStudent.confirm}
          pending={busy}
          disabled={flag === record?.isNewStudent}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              await writes.setNewStudent.mutateAsync({ ...scope, id: record!.id, isNewStudent: flag });
              return c.newStudent.done;
            })
          }
        >
          <Check id="new-student" label={c.newStudent.title.replace("?", "")} checked={flag} onChange={setFlag} />
        </Shell>
      );
    case "assign":
      return (
        <Shell
          title={c.assign.title}
          confirm={c.assign.confirm}
          pending={busy}
          disabled={!plan || !data.student.enrollmentId}
          onClose={onClose}
          onSubmit={() =>
            run(async () => {
              const result = await writes.assign.mutateAsync({
                ...scope,
                data: { enrollmentId: data.student.enrollmentId!, feeStructureId: plan },
              });
              return c.assign.done(result.installmentsCreated);
            })
          }
        >
          <Pick
            id="assign-plan"
            label={c.assign.plan}
            value={plan}
            options={data.structureChoices.map((s) => ({ value: s.id, label: s.name }))}
            placeholder={feesCopy.student.plan.choose}
            onChange={setPlan}
          />
        </Shell>
      );
  }
}
