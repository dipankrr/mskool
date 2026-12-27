import { useState } from "react";
import { useTranslation } from "react-i18next";

import { shareDocument } from "../../../lib/fee-print";
import { trpc } from "../../../lib/trpc";
import type { Download } from "./types";

/** Fetches this child's own report card or admit card, as the school prints it, and shares it as a PDF. */
export function useExamDocument(studentId: string) {
  const utils = trpc.useUtils();
  const { t } = useTranslation("exams");
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const run = async (kind: Download, id: string) => {
    const key = `${kind}-${id}`;
    if (busy) return;
    setBusy(key);
    setFailed(null);
    try {
      const document =
        kind === "report"
          ? await utils.portalExam.results.document.fetch({ studentId, cardId: id })
          : await utils.portalExam.schedule.admitCard.fetch({ studentId, examId: id });
      await shareDocument(document, t(kind === "report" ? "report.title" : "admit.title"), {
        title: t("download.browser.title"),
        body: t("download.browser.body"),
        go: t("download.browser.go"),
        cancel: t("download.browser.cancel"),
      });
    } catch {
      setFailed(key);
    } finally {
      setBusy(null);
    }
  };

  /** The Download button's state for one card. */
  return (kind: Download, id: string) => ({
    busy: busy === `${kind}-${id}`,
    failed: failed === `${kind}-${id}`,
    onPress: () => void run(kind, id),
  });
}
