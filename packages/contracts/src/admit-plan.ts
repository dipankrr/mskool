/**
 * The admit-card page plan (ADR-077): who gets what, in which order, on how many
 * sheets. Plain TypeScript with no imports, so the phone can run it
 * ("@repo/contracts/admit-plan") and the server lays pages out with the same rules.
 */

type AdmitWho = "everyone" | "clear" | "dues" | "selected";
type AdmitDuesTreatment = "card_notice" | "amount" | "card" | "notice" | "hold";
type AdmitLayout = "two" | "one";

/** A half-A4 card, a half-A4 card with the dues line, a whole sheet of card + notice, a half-A4 notice. */
export type AdmitPieceKind = "card" | "card_amount" | "card_notice" | "notice";
export type AdmitPiece = { studentId: string; kind: AdmitPieceKind };

export type AdmitPlan = {
  /** Cards first (roll order), then card-and-notice sheets, then notices. */
  pieces: AdmitPiece[];
  cards: number;
  notices: number;
  /** Students with dues who get nothing printed. */
  held: number;
  sheets: number;
};

/**
 * Students arrive in roll order. A student with `hasDues` not true is clear
 * (that includes a caller who may not see fees). Halves pair up on a sheet in
 * "two" layout; a card + notice always fills one sheet by itself.
 */
export function planAdmitCards(input: {
  students: readonly { studentId: string; hasDues: boolean | null }[];
  who: AdmitWho;
  dues: AdmitDuesTreatment;
  alsoNotices: boolean;
  layout: AdmitLayout;
  selected?: readonly string[];
}): AdmitPlan {
  const picked = new Set(input.selected ?? []);
  const cards: AdmitPiece[] = [];
  const sheets: AdmitPiece[] = [];
  const notices: AdmitPiece[] = [];
  let held = 0;

  for (const student of input.students) {
    const owes = student.hasDues === true;
    if (input.who === "selected" && !picked.has(student.studentId)) continue;
    if (input.who === "dues" && !owes) continue;
    if (!owes) {
      cards.push({ studentId: student.studentId, kind: "card" });
      continue;
    }
    if (input.who === "clear") {
      if (input.alsoNotices) notices.push({ studentId: student.studentId, kind: "notice" });
      else held += 1;
      continue;
    }
    switch (input.dues) {
      case "card_notice":
        sheets.push({ studentId: student.studentId, kind: "card_notice" });
        break;
      case "amount":
        cards.push({ studentId: student.studentId, kind: "card_amount" });
        break;
      case "card":
        cards.push({ studentId: student.studentId, kind: "card" });
        break;
      case "notice":
        notices.push({ studentId: student.studentId, kind: "notice" });
        held += 1;
        break;
      case "hold":
        held += 1;
        break;
    }
  }

  const halves = (count: number) => (input.layout === "two" ? Math.ceil(count / 2) : count);
  return {
    pieces: [...cards, ...sheets, ...notices],
    cards: cards.length + sheets.length,
    notices: sheets.length + notices.length,
    held,
    sheets: halves(cards.length) + sheets.length + halves(notices.length),
  };
}
