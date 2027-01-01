import { DEFAULT_TEMPLATE_ANSWERS, PLAIN_PASS_RULE, templateDraftSchema, type TemplateAnswers, type TemplateDraft } from "@repo/contracts/setup-template";

/**
 * The draft being checked, kept in this browser until it's created. Leaving
 * setup halfway ("Finish later", another page, a closed tab) and coming back
 * opens it where it was left. One per session, so branches never mix.
 */
export type Work = {
  source: "template" | "copy";
  answers: TemplateAnswers;
  branchId: string | null;
  step: "school" | "draft";
  /** `from` is what the draft was made from: changing those answers makes a new one. */
  draft: { from: string; draft: TemplateDraft; third: string | null; /** Changed by hand since it was made. */ touched?: boolean } | null;
};

const key = (sessionId: string) => `mskool.setup-draft.v3.${sessionId}`;

export function loadWork(sessionId: string): Work | null {
  try {
    const raw = window.localStorage.getItem(key(sessionId));
    if (!raw) return null;
    const work = JSON.parse(raw) as Work;
    if (!work.answers || (work.source !== "template" && work.source !== "copy")) return null;
    // Questions and fields added since it was saved take their usual answer.
    work.answers = { ...DEFAULT_TEMPLATE_ANSWERS, ...work.answers };
    if (work.draft?.draft?.passRule) work.draft.draft.passRule = { ...PLAIN_PASS_RULE, ...work.draft.draft.passRule };
    // Saved before the tick existed: a new school's Admission Fee starts with it.
    if (work.source === "template") {
      for (const x of work.draft?.draft?.fees?.types ?? []) {
        if (x.partOfAdmission === undefined && x.name === "Admission Fee" && x.category === "one_time" && x.frequency === "once") x.partOfAdmission = true;
      }
    }
    // A half-finished edit is fine to bring back; a shape this version can't draw is not.
    const shape = work.draft?.draft;
    if (shape && !(Array.isArray(shape.classes) && Array.isArray(shape.terms) && Array.isArray(shape.subjectTypes) && shape.grading && shape.passRule && shape.typeOf && shape.calendar?.weekChanges && shape.fees)) {
      return { ...work, step: "school", draft: null };
    }
    return work;
  } catch {
    return null;
  }
}

export function saveWork(sessionId: string, work: Work): void {
  try {
    window.localStorage.setItem(key(sessionId), JSON.stringify(work));
  } catch {
    // No storage: the draft still works, it just isn't there next time.
  }
}

export function clearWork(sessionId: string): void {
  try {
    window.localStorage.removeItem(key(sessionId));
  } catch {
    // Nothing was stored.
  }
}

export const isReady = (draft: TemplateDraft): boolean => templateDraftSchema.safeParse(draft).success;
