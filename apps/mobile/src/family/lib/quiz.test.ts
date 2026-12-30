import { answerText, isAnswered, quizScore, typedNumber } from "./quiz";

const OPTIONS = [
  { id: 1, text: "Reflected" },
  { id: 2, text: "Blocked" },
];

describe("quiz answers", () => {
  it("knows when a question has an answer", () => {
    expect(isAnswered("mcq_single", { option_ids: [2] })).toBe(true);
    expect(isAnswered("mcq_multi", { option_ids: [] })).toBe(false);
    expect(isAnswered("true_false", { value: false })).toBe(true);
    expect(isAnswered("numeric", { value: null })).toBe(false);
    expect(isAnswered("short_answer", { text: "  " })).toBe(false);
    expect(isAnswered("short_answer", null)).toBe(false);
  });

  it("reads an answer as words", () => {
    expect(answerText("mcq_single", { option_ids: [2] }, OPTIONS)).toBe("B. Blocked");
    expect(answerText("true_false", { value: true }, null, { yes: "Yes", no: "No" })).toBe("Yes");
    expect(answerText("numeric", { value: 42 })).toBe("42");
    expect(answerText("fill_blank", { text: "Sun" })).toBe("Sun");
  });

  it("counts right answers and those waiting for the teacher", () => {
    expect(quizScore({ answers: [{ isCorrect: true }, { isCorrect: false }, { isCorrect: null }] })).toEqual({ right: 1, pending: 1 });
  });
});

describe("typed numbers", () => {
  it("reads Bangla and English digits, commas and points", () => {
    expect(["12", "১২", "1.5", "1,5", "-3", " 7 ", "1,000", "1,00,000", ".5", "0"].map(typedNumber)).toEqual([12, 12, 1.5, 1.5, -3, 7, 1000, 100000, 0.5, 0]);
  });
  it("anything else is no answer, never a wrong one", () => {
    expect(["", " ", "-", "abc", "1/2", "12kg", "1.2.3"].map(typedNumber)).toEqual([null, null, null, null, null, null, null]);
  });
});

describe("part marks", () => {
  it("are marked, so nothing waits", () => {
    expect(quizScore({ answers: [{ isCorrect: null, marksAwarded: "2" }, { isCorrect: true, marksAwarded: "1" }] })).toEqual({ right: 1, pending: 0 });
    expect(quizScore({ answers: [{ isCorrect: null, marksAwarded: null }] })).toEqual({ right: 0, pending: 1 });
  });
});
