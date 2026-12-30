import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * WHO SEES AND DOES WHAT (ADR-129), through the real router:
 *   - each role's homework, on Home, in lists and by id, and nobody else's;
 *   - private questions only for whoever gave it and the child's own teachers;
 *   - a homework shared by two classes is changed as a whole only by someone
 *     who may act in both, or gave it;
 *   - `can` on the detail screen agrees with what the server then allows.
 */

import { db } from "@repo/db";
import { assignmentComments, assignments, studentAssignments, studentEnrollments, studentPortalAccess } from "@repo/db/schema";
import { enrollmentService } from "@repo/services";
import { eq } from "drizzle-orm";
import { buildHomeworkSchool, callerFor, hoursAhead, refusal, type HomeworkSchool } from "./homework-school";

let s: HomeworkSchool;
let maths6A: string;
let physics6A: string;
let maths7A: string;
let physics6B: string;
let shared: string;

const at = () => ({ organizationId: s.organizationId, schoolId: s.schoolId });
const by = (id: string) => ({ organizationId: s.organizationId, id });

beforeAll(async () => {
  s = await buildHomeworkSchool(`hwr-${randomUUID().slice(0, 8)}`);
  maths6A = (await s.give("maths", "Maths 6A", ["6A"], { comesBack: "sent" })).id;
  physics6A = (await s.give("physics", "Physics 6A", ["6A"], {}, "physics")).id;
  maths7A = (await s.give("classT", "Maths 7A", ["7A"])).id;
  physics6B = (await s.give("principal", "Physics 6B", ["6B"], {}, "physics")).id;
  shared = (await s.give("maths", "Shared 6A 6B", ["6A", "6B"])).id;
});

describe("what each person sees", () => {
  const all = () => [maths6A, physics6A, maths7A, physics6B, shared];
  const seen = async (who: keyof HomeworkSchool["as"], view?: string) =>
    (await s.as[who]("homework.list", { ...at(), ...(view ? { view } : {}) })).map((h: any) => h.id).sort();
  const expected = (ids: string[]) => [...ids].sort();

  it("lists", async () => {
    expect(await seen("maths")).toEqual(expected([maths6A, shared]));
    expect(await seen("physics")).toEqual(expected([physics6A]));
    // Class teacher of 6A who teaches Maths in 7A: all of 6A, only Maths in 7A.
    expect(await seen("classT")).toEqual(expected([maths6A, physics6A, shared, maths7A]));
    expect(await seen("classT", "mine")).toEqual(expected([maths7A]));
    expect(await seen("classOnly")).toEqual(expected([physics6B, shared]));
    expect(await seen("principal")).toEqual(expected(all()));
    expect(await seen("principal", "mine")).toEqual(expected([physics6B]));
    expect(await seen("head")).toEqual(expected(all()));
    expect(await seen("admin")).toEqual(expected(all()));
  });

  it("opening by id agrees with the list, and the answer key and board follow it", async () => {
    for (const who of ["maths", "physics", "classT", "classOnly", "head"] as const) {
      const mine = new Set(await seen(who));
      for (const id of all()) {
        for (const path of ["homework.byId", "homework.questions.get", "homework.comments.list", "homework.comments.threads"]) {
          if (mine.has(id)) await s.as[who](path, by(id));
          else expect((await refusal(s.as[who](path, by(id)))).code, `${who} ${path}`).toBe("NOT_FOUND");
        }
      }
    }
  });

  it("Home opens to your own work when you teach, and says what else you can switch to", async () => {
    const home = async (who: keyof HomeworkSchool["as"], view?: string) => {
      const h = await s.as[who]("homework.home", { ...at(), ...(view ? { view } : {}) });
      return { view: h.view, teaches: h.teaches, wide: h.wide, out: h.outNow.map((x: any) => x.id).sort() };
    };
    expect(await home("principal")).toEqual({ view: "mine", teaches: true, wide: "school", out: [physics6B] });
    expect((await home("principal", "all")).out).toEqual(expected(all()));
    expect(await home("classT")).toEqual({ view: "mine", teaches: true, wide: "class", out: [maths7A] });
    expect((await home("classT", "all")).out).toEqual(expected([maths6A, physics6A, shared, maths7A]));
    expect(await home("maths")).toMatchObject({ view: "mine", teaches: true, wide: "none" });
    expect(await home("head")).toMatchObject({ view: "all", teaches: false, wide: "school" });
    expect(await home("classOnly")).toMatchObject({ view: "all", teaches: false, wide: "class" });
  });

  it("classes to give to are only the ones the save accepts", async () => {
    const pairs = async (who: keyof HomeworkSchool["as"], input: Record<string, unknown> = {}) =>
      (await s.as[who]("homework.pairs", { ...at(), ...input }))
        .flatMap((p: any) => p.sections.map((x: any) => `${p.subjectName} ${x.className.slice(-1)}${x.sectionName}`))
        .sort();
    // Physics in 7A used to be offered here, and refused on saving.
    expect(await pairs("classT")).toEqual(["Maths 6A", "Maths 7A", "Physics 6A"]);
    expect(await pairs("principal")).toEqual(["Physics 6B"]);
    expect(await pairs("principal", { for: "read" })).toHaveLength(6);
    expect(await pairs("principal", { for: "read", view: "mine" })).toEqual(["Physics 6B"]);
    expect(await pairs("maths")).toEqual(["Maths 6A", "Maths 6B"]);
    const refused = await refusal(s.give("classT", "No", ["7A"], {}, "physics"));
    expect(refused.code).toBe("FORBIDDEN");
  });

  it("a colleague's draft stays out of the list and does not shorten it", async () => {
    const draft = await s.give("maths", "Maths draft", ["6A"], { give: false });
    expect((await s.as.head("homework.list", { ...at(), limit: 5 })).map((h: any) => h.id)).not.toContain(draft.id);
    expect(await s.as.head("homework.list", { ...at(), limit: 5 })).toHaveLength(5);
    expect((await s.as.maths("homework.list", at())).map((h: any) => h.id)).toContain(draft.id);
  });
});

describe("homework that went to several classes", () => {
  it("only whoever gave it, or someone who reaches every class, changes all of it", async () => {
    const other = await s.give("maths", "Two classes", ["6A", "6B"]);
    const base = { ...by(other.id), ...s.pair("6A") };
    // The class teacher of 6A reaches 6A only.
    for (const [path, extra] of [
      ["homework.update", { title: "Changed" }],
      ["homework.close", {}],
      ["homework.cancel", {}],
      ["homework.moveDue", { dueAt: hoursAhead(40) }],
    ] as const) {
      const r = await refusal(s.as.classT(path, { ...base, ...extra }));
      expect(r.message, path).toMatch(/classes you don't teach/);
    }
    // Their own class's date they may move; the other class's they may not.
    await s.as.classT("homework.moveDue", { ...base, dueAt: hoursAhead(40), onlySectionId: s.section["6A"] });
    expect((await refusal(s.as.classT("homework.moveDue", { ...base, dueAt: hoursAhead(40), onlySectionId: s.section["6B"] }))).code).toBe("NOT_FOUND");
    const mina = await s.row(other.id, "mina");
    expect((await refusal(s.as.classT("homework.moveDue", { ...base, dueAt: hoursAhead(40), onlyStudentAssignmentId: mina!.id }))).code).toBe("NOT_FOUND");
    expect((await s.row(other.id, "mina"))!.effectiveDueAt).toEqual(mina!.effectiveDueAt);

    const seen = await s.as.classT("homework.byId", by(other.id));
    expect(seen.can).toMatchObject({ edit: false, close: false, cancel: false, moveDue: true, moveDueForAll: false });
    expect(Object.fromEntries(seen.sections.map((x: any) => [x.sectionName, x.canCheck]))).toEqual({ A: true, B: false });

    expect((await s.as.maths("homework.byId", by(other.id))).can).toMatchObject({ edit: true, close: true, cancel: true, moveDueForAll: true });
    expect((await s.as.maths("homework.update", { ...base, title: "Changed" })).title).toBe("Changed");
    // A principal reads and checks, and has never been able to edit (their role).
    expect((await s.as.head("homework.byId", by(other.id))).can).toMatchObject({ edit: false, giveAgain: false, updateSectionId: null });
  });
});

describe("private questions", () => {
  const ask = (who: "asha" | "mina", homeworkId: string, body: string, toClass = false) =>
    s.row(homeworkId, who).then((r) =>
      callerFor(s.family[who])("portalHomework.comments.post", { studentId: s.kid[who], studentAssignmentId: r!.id, toClass, body }),
    );

  it("the teacher sees who asked, reads it, and answers", async () => {
    await ask("asha", shared, "Is question 3 needed?");
    await ask("mina", shared, "I was ill");
    await ask("asha", shared, "Which page?", true);

    const before = await s.as.maths("homework.byId", by(shared));
    expect(before).toMatchObject({ commentCount: 3, newCommentCount: 3 });
    // 6A's class teacher counts and lists only 6A's child.
    expect((await s.as.classT("homework.byId", by(shared))).newCommentCount).toBe(2);
    expect((await s.as.classT("homework.comments.threads", by(shared))).threads.map((t: any) => t.name)).toEqual(["asha Das"]);
    const mina = (await s.row(shared, "mina"))!.id;
    expect((await refusal(s.as.classT("homework.comments.list", { ...by(shared), studentAssignmentId: mina }))).code).toBe("NOT_FOUND");

    const { threads, boardNewCount } = await s.as.maths("homework.comments.threads", by(shared));
    expect(boardNewCount).toBe(1);
    expect(threads.map((t: any) => [t.name, t.newCount, t.lastBody, t.lastFromStaff])).toEqual([
      ["mina Das", 1, "I was ill", false],
      ["asha Das", 1, "Is question 3 needed?", false],
    ]);

    // Home names it for whoever gave or teaches it, and for nobody looking in from above.
    const waiting = async (who: keyof HomeworkSchool["as"], view?: string) =>
      (await s.as[who]("homework.home", { ...at(), ...(view ? { view } : {}) })).questions.map((q: any) => [q.homework.id, q.count]);
    expect(await waiting("maths")).toEqual([[shared, 3]]);
    expect(await waiting("head")).toEqual([]);
    expect(await waiting("classT", "all")).toEqual([]);

    // Looking in from above does not clear the teacher's "new".
    const asha = (await s.row(shared, "asha"))!.id;
    await s.as.head("homework.comments.list", { ...by(shared), studentAssignmentId: asha });
    const thread = await s.as.maths("homework.comments.list", { ...by(shared), studentAssignmentId: asha });
    expect(thread.map((c: any) => [c.body, c.isNew])).toEqual([["Is question 3 needed?", true]]);
    expect((await s.as.maths("homework.byId", by(shared))).newCommentCount).toBe(2);

    // Section-level teachers could never answer before: the gate asked for the whole school.
    const answered = await s.as.maths("homework.comments.post", {
      ...by(shared), ...s.pair("6A"), studentAssignmentId: asha, body: "Yes, all of it.",
    });
    expect(answered.map((c: any) => [c.body, c.fromStaff])).toEqual([["Is question 3 needed?", false], ["Yes, all of it.", true]]);
    const family = await callerFor(s.family.asha)("portalHomework.comments.list", { studentId: s.kid.asha, studentAssignmentId: asha });
    expect(family.at(-1)).toMatchObject({ body: "Yes, all of it.", fromStaff: true });
    // Mina's thread through 6A's pair, or another subject's teacher, is refused.
    expect((await refusal(s.as.maths("homework.comments.post", { ...by(shared), ...s.pair("6A"), studentAssignmentId: mina, body: "x" }))).code).toBe("NOT_FOUND");
    expect((await refusal(s.as.physics("homework.comments.post", { ...by(shared), ...s.pair("6A", "physics"), body: "x" }))).code).toBe("NOT_FOUND");
  });

  it("removing a message follows the same reach", async () => {
    await ask("mina", shared, "Please ignore");
    const mina = (await s.row(shared, "mina"))!.id;
    const [last] = (await s.as.maths("homework.comments.list", { ...by(shared), studentAssignmentId: mina })).slice(-1);
    expect((await refusal(s.as.classT("homework.comments.delete", { ...by(last.id), ...s.pair("6A") }))).code).toBe("NOT_FOUND");
    await s.as.maths("homework.comments.delete", { ...by(last.id), ...s.pair("6B") });
    expect((await s.as.maths("homework.comments.list", { ...by(shared), studentAssignmentId: mina })).map((c: any) => c.id)).not.toContain(last.id);
  });

  it("a teacher whose own child is at the school still writes as the teacher", async () => {
    await db.insert(studentPortalAccess).values({ userId: s.people.maths, studentId: s.kid.ravi, isActive: true });
    await s.as.maths("homework.comments.post", { ...by(maths6A), ...s.pair("6A"), body: "Bring a ruler." });
    expect((await s.as.maths("homework.comments.list", by(maths6A)))[0]).toMatchObject({ fromStaff: true });
    const asha = (await s.row(maths6A, "asha"))!.id;
    const get = await callerFor(s.family.asha)("portalHomework.get", { studentId: s.kid.asha, studentAssignmentId: asha });
    expect(get.newReplies).toBe(1);
  });

  it("the link in the notification opens the right place", async () => {
    await ask("asha", physics6A, "Private one");
    await ask("asha", physics6A, "For everyone", true);
    const asha = (await s.row(physics6A, "asha"))!.id;
    const links = (await s.events("homework.question", physics6A)).map((e) => (e.params as { link: string }).link).sort();
    expect(links).toEqual([`/homework/comments?id=${physics6A}`, `/homework/thread?id=${physics6A}&studentAssignmentId=${asha}`]);
  });
});

describe("moving the due date", () => {
  const past = (id: string, extra: Record<string, unknown> = {}) => {
    const gone = new Date(Date.now() - 3600_000);
    return Promise.all([
      db.update(assignments).set({ dueAt: gone, closeAt: gone }).where(eq(assignments.id, id)),
      db.update(studentAssignments).set({ effectiveDueAt: gone, effectiveCloseAt: gone, ...extra }).where(eq(studentAssignments.assignmentId, id)),
    ]);
  };

  it("for everyone gives children marked missed another chance", async () => {
    const hw = await s.give("maths", "Missed", ["6A"], { comesBack: "sent" });
    await past(hw.id, { status: "missing" });
    await s.as.maths("homework.moveDue", { ...by(hw.id), ...s.pair("6A"), dueAt: hoursAhead(30) });
    for (const who of ["asha", "ravi"] as const) expect((await s.row(hw.id, who))!.status).toBe("assigned");
    const asha = (await s.row(hw.id, "asha"))!.id;
    const get = await callerFor(s.family.asha)("portalHomework.get", { studentId: s.kid.asha, studentAssignmentId: asha });
    expect(get).toMatchObject({ word: "to_do", canSend: true });
  });

  it("a closed homework opens again for those who had not sent it", async () => {
    const hw = await s.give("maths", "Closed", ["6A"], { comesBack: "sent" });
    await s.as.maths("homework.close", { ...by(hw.id), ...s.pair("6A") });
    expect((await s.row(hw.id, "asha"))!.status).toBe("missing");
    expect((await s.as.maths("homework.byId", by(hw.id))).can).toMatchObject({ reopen: true, close: false, moveDue: false });
    expect((await s.as.maths("homework.moveDue", { ...by(hw.id), ...s.pair("6A"), dueAt: hoursAhead(30) })).status).toBe("published");
    expect((await s.row(hw.id, "asha"))!.status).toBe("assigned");
  });

  it("work that is now in time stops being late, and an earlier date makes nothing late", async () => {
    const hw = await s.give("maths", "Late", ["6A"], { comesBack: "sent", closeAt: hoursAhead(60) });
    const asha = (await s.row(hw.id, "asha"))!.id;
    await db
      .update(studentAssignments)
      .set({ effectiveDueAt: new Date(Date.now() - 1000) })
      .where(eq(studentAssignments.assignmentId, hw.id));
    await db.update(assignments).set({ dueAt: new Date(Date.now() - 1000) }).where(eq(assignments.id, hw.id));
    const sent = await callerFor(s.family.asha)("portalHomework.send", { studentId: s.kid.asha, studentAssignmentId: asha, bodyText: "Done" });
    expect(sent).toMatchObject({ word: "late" });
    await s.as.maths("homework.moveDue", { ...by(hw.id), ...s.pair("6A"), dueAt: hoursAhead(5) });
    const get = () => callerFor(s.family.asha)("portalHomework.get", { studentId: s.kid.asha, studentAssignmentId: asha });
    expect(await get()).toMatchObject({ word: "sent", submission: { isLate: false } });
    await s.as.maths("homework.moveDue", { ...by(hw.id), ...s.pair("6A"), dueAt: hoursAhead(1) });
    expect(await get()).toMatchObject({ word: "sent" });
  });
});

describe("children who join and leave", () => {
  it("a new child gets the class's open homework, at the class's own due time", async () => {
    const open = await s.give("maths", "Open", ["6A", "6B"], { dueAt: hoursAhead(50) });
    await s.as.maths("homework.moveDue", { ...by(open.id), ...s.pair("6A"), dueAt: hoursAhead(70), onlySectionId: s.section["6A"] });
    const picked = await s.give("maths", "Picked", ["6A"], { studentEnrollmentIds: [s.enrollment.asha] });
    const over = await s.give("maths", "Over", ["6A"]);
    const gone = new Date(Date.now() - 1000);
    await db.update(studentAssignments).set({ effectiveDueAt: gone, effectiveCloseAt: gone }).where(eq(studentAssignments.assignmentId, over.id));
    const cancelled = await s.give("maths", "Cancelled", ["6A"]);
    await s.as.maths("homework.cancel", { ...by(cancelled.id), ...s.pair("6A") });

    const nila = await s.addKid("nila", "7A");
    await enrollmentService.moveEnrollment(s.scope, nila.enrollmentId, {
      classId: s.classOf["6A"],
      sectionId: s.section["6A"],
    }, s.people.admin);
    const got = await s.row(open.id, nila);
    expect(got).toMatchObject({ sectionId: s.section["6A"], status: "assigned" });
    expect(got!.effectiveDueAt).toEqual((await s.row(open.id, "asha"))!.effectiveDueAt);
    for (const id of [picked.id, over.id, cancelled.id]) expect(await s.row(id, nila)).toBeUndefined();

    // Moved next door, the homework both classes have goes with them.
    await enrollmentService.moveEnrollment(s.scope, nila.enrollmentId, {
      classId: s.classOf["6B"],
      sectionId: s.section["6B"],
    }, s.people.admin);
    expect((await s.row(open.id, nila))!.sectionId).toBe(s.section["6B"]);
  });

  it("a child who left is not counted, listed or waited for", async () => {
    const lina = await s.addKid("lina", "6A");
    const hw = await s.give("maths", "Leaver", ["6A"]);
    const total = async () => (await s.as.maths("homework.byId", by(hw.id))).sections[0].total;
    const before = await total();
    await db.update(studentEnrollments).set({ enrollmentStatus: "withdrawn" }).where(eq(studentEnrollments.id, lina.enrollmentId));
    expect(await total()).toBe(before - 1);
    const list = await s.as.maths("homework.register.get", { ...by(hw.id), ...s.pair("6A") });
    expect(list.rows.map((r: any) => r.studentId)).not.toContain(lina.studentId);
    const saved = await s.as.maths("homework.register.save", {
      ...by(hw.id), ...s.pair("6A"),
      results: list.rows.map((r: any) => ({ studentAssignmentId: r.studentAssignmentId, checkStatus: "done" })),
    });
    expect(saved.counts.unchecked).toBe(0);
  });

  it("a family is not told work was checked when their child was only marked absent", async () => {
    const hw = await s.give("maths", "Absent", ["6A"]);
    const id = (await s.row(hw.id, "asha"))!.id;
    const save = (checkStatus: string) =>
      s.as.maths("homework.register.save", { ...by(hw.id), ...s.pair("6A"), results: [{ studentAssignmentId: id, checkStatus }] });
    await save("absent");
    expect(await s.events("homework.checked", hw.id)).toHaveLength(0);
    await save("done");
    expect(await s.events("homework.checked", hw.id)).toHaveLength(1);
  });
});

describe("drafts", () => {
  it("a quiz's score and answer rules come back for the edit screen", async () => {
    const quiz = await s.give("maths", "Quiz", ["6A"], { kind: "quiz", comesBack: undefined, gradingMode: undefined, give: false });
    expect((await s.as.maths("homework.byId", by(quiz.id))).quizSettings).toBeNull();
    await s.as.maths("homework.questions.set", {
      ...by(quiz.id), ...s.pair("6A"),
      questions: [{ position: 1, questionType: "true_false", body: "2 is even", marks: "1", correctAnswer: { value: true } }],
      settings: { showScore: "after_close", showAnswers: "never" },
    });
    expect((await s.as.maths("homework.byId", by(quiz.id))).quizSettings).toEqual({ showScore: "after_close", showAnswers: "never" });
  });

  it("stay editable after their due time, and are given once the date is right", async () => {
    const draft = await s.give("maths", "Old draft", ["6A"], { give: false });
    await db.update(assignments).set({ dueAt: new Date(Date.now() - 3600_000), closeAt: new Date(Date.now() - 3600_000) }).where(eq(assignments.id, draft.id));
    const base = { ...by(draft.id), ...s.pair("6A") };
    expect((await refusal(s.as.maths("homework.give", base))).message).toMatch(/due time has already passed/);
    const saved = await s.as.maths("homework.update", {
      ...base, title: "New title", sectionIds: [s.section["6A"], s.section["6B"]], dueAt: hoursAhead(24), comesBack: "sent",
    });
    expect(saved).toMatchObject({ title: "New title", status: "draft", comesBack: "sent" });
    expect(saved.sections).toHaveLength(2);
    expect((await s.as.maths("homework.give", base)).status).toBe("published");
    expect(await s.row(draft.id, "mina")).toBeDefined();
  });
});

it("the board keeps old messages readable (comments are only ever hidden)", async () => {
  const rows = await db.select().from(assignmentComments).where(eq(assignmentComments.schoolId, s.schoolId));
  expect(rows.some((r) => r.isDeleted)).toBe(true);
});
