import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../../components/capsule-button";
import { DateField } from "../../../components/date-field";
import { FormSheet } from "../../../components/form-sheet";
import { Notice } from "../../../components/notice";
import { toCsv } from "../../../lib/csv";
import { toFriendlyError } from "../../../lib/errors";
import { feesBooksCopy } from "../../../lib/fees-books-copy";
import { feesCopy } from "../../../lib/fees-copy";
import { ledgerTypeLabel, monthNameOf, paymentModeLabel, PAYMENT_STATUS_LABEL, type PaymentStatus } from "../../../lib/fees";
import { shareFile } from "../../../lib/files";
import { printDocument, shareDocument, type PrintableDocument } from "../../../lib/fee-print";
import { todayIso } from "../../../lib/format";
import { trpc } from "../../../lib/trpc";
import { spacing } from "../../../theme/tokens";
import { RollPaperPick, type RollPaper } from "../roll-paper";
import type { FeeLedgerEntry, FeePaymentListRow } from "../types";
import { effectOf } from "./figures";
import { periodWhen } from "./period-sheet";
import type { Period } from "./period";
import { PickRow } from "./ui";

const words = feesBooksCopy.share;
type Scope = { organizationId: string; schoolId: string; academicYearId: string };
type Utils = ReturnType<typeof trpc.useUtils>;
type Choice = "day" | "list" | "cheques" | "report" | "statement";
export type PaymentsAsked = Omit<Parameters<Utils["fees"]["dashboard"]["receipts"]["fetch"]>[0], "page" | "pageSize" | "days">;
export type LedgerAsked = Omit<Parameters<Utils["fees"]["dashboard"]["ledger"]["fetch"]>[0], "page" | "pageSize" | "days">;

async function everyPage<T>(size: number, page: (at: number) => Promise<{ rows: T[]; total: number }>): Promise<T[]> {
  const rows: T[] = [];
  for (let at = 1; ; at += 1) {
    const got = await page(at);
    rows.push(...got.rows);
    if (at * size >= got.total || got.rows.length === 0) return rows;
  }
}

const paymentLine = (row: FeePaymentListRow): string[] => [
  row.paymentDate,
  row.receiptNumber,
  row.admissionNumber,
  row.studentName,
  row.className ?? "",
  row.sectionName ?? "",
  paymentModeLabel(row.mode),
  row.reference ?? "",
  row.bankName ?? "",
  row.amount,
  row.lateFeeAmount,
  row.discountAmount,
  row.totalAmount,
  row.refundedAmount,
  PAYMENT_STATUS_LABEL[row.status as PaymentStatus] ?? row.status,
  row.collectedByName ?? "",
];

const entryLine = (row: FeeLedgerEntry): string[] => {
  const effect = effectOf(row);
  return [
    row.date,
    feesBooksCopy.ledger.types[row.type] ?? ledgerTypeLabel(row.type),
    row.feeHeadName ?? "",
    row.studentName ?? feesBooksCopy.ledger.school,
    row.className ?? "",
    row.sectionName ?? "",
    row.receiptNumber ?? "",
    ...(["in", "out", "off", "added"] as const).map((way) => (way === effect ? row.amount : "")),
    row.description ?? "",
  ];
};

/**
 * Everything Payments, the Ledger and one student's ledger can print or send.
 * The list, on paper or as an Excel file, holds the days, name and types the screen shows now.
 */
export function ShareSheet({
  scope,
  session,
  period,
  asked,
  student,
  canReport,
  only,
  onClose,
  testID,
}: {
  scope: Scope;
  session: { name: string; startDate: string; endDate: string };
  period: Period;
  asked: { payments: PaymentsAsked } | { entries: LedgerAsked };
  student?: { id: string; name: string };
  /** The day book, monthly report and statement need the fee report permission. */
  canReport: boolean;
  /** Opened for one paper, so the others stay out of the way. */
  only?: Choice;
  onClose: () => void;
  testID: string;
}) {
  const utils = trpc.useUtils();
  const today = todayIso();
  const lastDay = today < session.endDate ? today : session.endDate;
  const month = /^\d/.test(period) ? period : lastDay.slice(0, 7);
  const when = periodWhen(period);
  const [day, setDay] = useState(() => {
    if (!/^\d/.test(period) || lastDay.startsWith(period)) return lastDay;
    const [y, m] = period.split("-").map(Number) as [number, number];
    return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  });
  const payments = "payments" in asked;
  const list = { id: "list" as const, label: student ? words.studentEntries : payments ? words.payments(when) : words.entries(when), sub: words.listHelp };
  const all: { id: Choice; label: string; sub: string }[] = student
    ? [...(canReport ? [{ id: "statement" as const, label: words.statement, sub: words.statementHelp }] : []), list]
    : [
        ...(canReport ? [{ id: "day" as const, label: words.day, sub: words.dayHelp }] : []),
        list,
        ...(payments ? [{ id: "cheques" as const, label: words.cheques, sub: words.chequesHelp }] : []),
        ...(payments && canReport ? [{ id: "report" as const, label: words.report(monthNameOf(month)), sub: words.reportHelp }] : []),
      ];
  const rows = only ? all.filter((row) => row.id === only) : all;
  const [choice, setChoice] = useState<Choice>(rows[0]!.id);
  const [dayPaper, setDayPaper] = useState<RollPaper>("a4");
  const [busy, setBusy] = useState<"print" | "share" | "file" | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = (): Promise<PrintableDocument> => {
    const base = { organizationId: scope.organizationId, schoolId: scope.schoolId };
    const fresh = { staleTime: 0 };
    if (choice === "list") {
      if ("payments" in asked) return utils.fees.document.payments.fetch({ ...base, data: asked.payments }, fresh);
      return utils.fees.document.entries.fetch({ ...base, data: asked.entries }, fresh);
    }
    if (choice === "cheques") return utils.fees.document.chequeList.fetch({ ...base, academicYearId: scope.academicYearId }, fresh);
    if (choice === "report") return utils.fees.document.monthReport.fetch({ ...base, data: { academicYearId: scope.academicYearId, month } }, fresh);
    if (choice === "statement") return utils.fees.document.statement.fetch({ ...base, academicYearId: scope.academicYearId, studentId: student!.id }, fresh);
    return utils.fees.document.dayBook.fetch({ ...base, data: { academicYearId: scope.academicYearId, date: day, paper: dayPaper === "a4" ? undefined : dayPaper } }, fresh);
  };

  const shareList = async () => {
    const name = student ? student.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") : period === "session" ? session.name : period === "today" ? today : period;
    const file =
      "payments" in asked
        ? {
            name: words.paymentsFile(name),
            text: toCsv(words.paymentsHead, (await everyPage(100, (page) => utils.fees.dashboard.receipts.fetch({ ...asked.payments, page, pageSize: 100 }, { staleTime: 0 }))).map(paymentLine)),
          }
        : {
            name: words.entriesFile(name),
            text: toCsv(words.entriesHead, (await everyPage(200, (page) => utils.fees.dashboard.ledger.fetch({ ...asked.entries, page, pageSize: 200 }, { staleTime: 0 }))).map(entryLine)),
          };
    await shareFile({ name: file.name.replace(/[/\\]/g, "-"), mimeType: "text/csv", uti: "public.comma-separated-values-text", content: { text: file.text } }, words.title);
  };

  const run = async (kind: "print" | "share" | "file") => {
    setError(null);
    setBusy(kind);
    try {
      if (kind === "file") await shareList();
      else if (kind === "print") await printDocument(await load());
      else await shareDocument(await load(), words.title);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(null);
    }
  };

  return (
    <FormSheet
      title={only ? rows[0]!.label : words.title}
      onClose={onClose}
      testIDPrefix={testID}
      footer={
        <View style={styles.footer}>
          <CapsuleButton title={words.print} icon="print" variant="secondary" size="compact" loading={busy === "print"} disabled={busy !== null} onPress={() => void run("print")} style={styles.half} testID={`${testID}-print`} />
          {choice === "list" ? (
            <CapsuleButton title={words.file} variant="secondary" size="compact" loading={busy === "file"} disabled={busy !== null} onPress={() => void run("file")} style={styles.half} testID={`${testID}-file`} />
          ) : null}
          <CapsuleButton title={choice === "list" ? words.pdfShort : words.pdf} icon="share" size="compact" loading={busy === "share"} disabled={busy !== null} onPress={() => void run("share")} style={styles.half} testID={`${testID}-share`} />
        </View>
      }
    >
      {only ? null : (
        <View accessibilityRole="radiogroup" style={styles.rows}>
          {rows.map((row) => (
            <PickRow key={row.id} label={row.label} sub={row.sub} on={row.id === choice} onPress={() => setChoice(row.id)} testID={`${testID}-${row.id}`} />
          ))}
        </View>
      )}
      {choice === "day" ? (
        <View style={styles.day}>
          <DateField label={words.whichDay} value={day} onChange={setDay} minimumDate={session.startDate} maximumDate={lastDay} testID={`${testID}-which-day`} />
          <RollPaperPick help={feesCopy.print.dayPaperHelp} value={dayPaper} onChange={setDayPaper} testID={`${testID}-day-paper`} />
        </View>
      ) : null}
      {error ? <Notice tone="critical" message={toFriendlyError(error).message} testID={`${testID}-error`} /> : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: "row", gap: spacing.sm },
  half: { flex: 1 },
  day: { gap: spacing.lg },
  /* The form sheet has its own side padding; a row brings its own too. */
  rows: { marginHorizontal: -spacing.lg },
});
