import { atSchoolLevel, requireSchoolId } from "./academic.service";
import { portalAccessService } from "./portal-access.service";
import { refuse } from "./service-error";
import { scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import type {
  addGuardianInput,
  detachGuardianInput,
  guardianViewSchema,
  updateGuardianInput,
} from "@repo/contracts";
import type { z } from "zod";
import { db } from "@repo/db";
import {
  account,
  guardians,
  studentGuardians,
  studentPortalAccess,
  students,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

/**
 * `z.input`, not `z.infer`: the boolean flags carry contract defaults, so
 * the OUTPUT type requires them while the INPUT does not. Direct callers
 * (tests, the seed) omit the flags, and typing them as required would force
 * every one of them to spell out what the schema already decides.
 *
 * The service names the student `studentId` throughout — row-addressed
 * routers name it `id` (the builder extends every such input with it) and
 * map across at the call site.
 */
type AddGuardianData = z.input<typeof addGuardianInput> & { studentId: string };
type UpdateGuardianData = z.input<typeof updateGuardianInput> & { studentId: string };
type DetachGuardianData = z.input<typeof detachGuardianInput> & { studentId: string };
type GuardianViewRow = z.infer<typeof guardianViewSchema>;

/**
 * GUARDIANS — the parents' contact truth, and the death of the typed-digits
 * box (ADR-037's follow-up).
 *
 * `guardians` rows are org-scoped contact records (ADR-006: no login);
 * `student_guardians` ties them to students. The family login FOLLOWS the
 * contact data automatically: saving a portal-enabled phone creates the
 * pending link (`portalAccessService.ensureLink` — one-way import, no
 * cycle), so staff never type digits into a credential UI again.
 *
 * Corrections move links, never rename credentials: a phone edit revokes
 * the old link and pends the new one; `canAccessPortal: false` (or a
 * detach) revokes that guardian's links for the student. The shared-number
 * household shares the login by construction — revoking checks no other
 * live relation rides the same digits first.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

const STUDENT_SCOPE_COLUMNS: ScopeColumns = {
  organizationId: students.organizationId,
  schoolId: students.schoolId,
} as const;

/** Calendar fact in IST (same reasoning as staff.service's copy). */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const todayIst = () => new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);

type LiveRelation = {
  relationId: string;
  guardianId: string;
  phone: string;
};

export class GuardianService {
  /** A child's parents change one save at a time. */
  private async lockParents(tx: Tx, studentId: string) {
    await tx.select({ id: students.id }).from(students).where(eq(students.id, studentId)).for("update");
  }

  /** Live (unended) guardian relations of one student, with phones. */
  private async liveRelations(studentId: string): Promise<LiveRelation[]> {
    const rows = await db
      .select({
        relationId: studentGuardians.id,
        guardianId: studentGuardians.guardianId,
        phone: guardians.phone,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(
        and(eq(studentGuardians.studentId, studentId), isNull(studentGuardians.endedOn)),
      );
    return rows;
  }

  /**
   * Every child whose login a phone correction must move: the edited child,
   * plus each sibling this guardian has a live relation to, in this org.
   * `sharedOld` is the per-child household check (another live guardian of
   * THAT child on the old digits), read before the edit. A sibling in
   * another branch gets that branch's scope for the link calls: the guardian
   * record is organisation-wide, so the correction already is too.
   */
  private async childrenToMove(
    scope: DataScope,
    guardianId: string,
    editedStudentId: string,
    oldPhone: string,
  ) {
    const rows = await db
      .select({
        studentId: studentGuardians.studentId,
        schoolId: students.schoolId,
        canAccessPortal: studentGuardians.canAccessPortal,
        endedOn: studentGuardians.endedOn,
      })
      .from(studentGuardians)
      .innerJoin(students, eq(studentGuardians.studentId, students.id))
      .where(
        and(
          eq(studentGuardians.guardianId, guardianId),
          eq(students.organizationId, scope.organizationId),
        ),
      );
    const children = rows.filter(
      (row) => row.studentId === editedStudentId || !row.endedOn,
    );
    const out: {
      studentId: string;
      scope: DataScope;
      canAccessPortal: boolean;
      sharedOld: boolean;
    }[] = [];
    for (const child of children) {
      if (out.some((seen) => seen.studentId === child.studentId)) continue;
      const live = await this.liveRelations(child.studentId);
      out.push({
        studentId: child.studentId,
        // A sign-in belongs to the school, not a class. A request for one
        // section (the saved-students sheet) must still switch the old one off.
        scope: { ...atSchoolLevel(scope), schoolId: child.schoolId },
        canAccessPortal: child.canAccessPortal && !child.endedOn,
        sharedOld: live.some((row) => row.guardianId !== guardianId && row.phone === oldPhone),
      });
    }
    return out;
  }

  /**
   * Revoke one login's links to one student, but only when no OTHER live
   * guardian relation still rides the same digits (shared household keeps
   * working; the audit names the guardian whose relation ended).
   */
  private async revokeUnlessShared(
    scope: DataScope,
    actorUserId: string,
    studentId: string,
    userId: string,
    keepDigits: string[],
  ) {
    const live = await this.liveRelations(studentId);
    const [login] = await db
      .select({ username: user.username })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (login?.username && keepDigits.includes(login.username)) return;
    const stillRides = live.some((row) => keepDigits.includes(row.phone));
    if (stillRides) return;
    await portalAccessService.revokeLink(atSchoolLevel(scope), actorUserId, { studentId, userId });
  }

  /**
   * The guardian record this contact is, among those on the same phone in the
   * org. ADR-037: one phone is one family login, but father and mother stay
   * distinguishable even when they share the number. So the same digits are
   * the same PERSON only when the relation matches a link they already hold
   * (the father of a sibling), or, failing that, the name matches. Otherwise
   * it is another person on a shared number and gets their own record.
   */
  private async findSamePerson(
    organizationId: string,
    input: { phone: string; firstName: string; relation: string },
    ex: Executor = db,
  ) {
    const onPhone = await ex
      .select()
      .from(guardians)
      .where(and(eq(guardians.organizationId, organizationId), eq(guardians.phone, input.phone)));
    if (onPhone.length === 0) return null;

    const links = await ex
      .select({ guardianId: studentGuardians.guardianId, relation: studentGuardians.relation })
      .from(studentGuardians)
      .where(inArray(studentGuardians.guardianId, onPhone.map((g) => g.id)));
    const byRelation = onPhone.find((g) =>
      links.some((l) => l.guardianId === g.id && l.relation === input.relation),
    );
    if (byRelation) return byRelation;

    const name = input.firstName.trim().toLowerCase();
    return onPhone.find((g) => g.firstName.trim().toLowerCase() === name) ?? null;
  }

  /**
   * Adds a guardian to a student, reusing the record when it is the same
   * person (see `findSamePerson`). A portal-enabled phone immediately gains
   * the pending link; two guardians on one phone share that one login.
   *
   * `ex` is the admission's transaction when the guardian is saved as part of
   * one admission (`admissionService.admit`); alone, it runs as before.
   */
  async addGuardian(
    scope: DataScope,
    actorUserId: string,
    input: AddGuardianData,
    ex?: Tx,
  ): Promise<GuardianViewRow | null> {
    // One save, whole or not at all.
    if (!ex) return db.transaction((tx) => this.addGuardian(scope, actorUserId, input, tx));
    const schoolId = requireSchoolId(scope);
    const [student] = await ex
      .select({ id: students.id, firstName: students.firstName, lastName: students.lastName })
      .from(students)
      .where(
        and(
          eq(students.id, input.studentId),
          eq(students.schoolId, schoolId),
          eq(students.status, "active"),
        ),
      )
      // The child's parents change one save at a time: a double press can't
      // link someone twice, and there is never a second main parent.
      .for("update");
    if (!student) return null;

    let guardian = await this.findSamePerson(scope.organizationId, input, ex);
    // Pre-check before anything is written: the same person already on this
    // child is a plain refusal, not a stray guardian record or a raw error.
    if (guardian) {
      const [live] = await ex
        .select({ id: studentGuardians.id })
        .from(studentGuardians)
        .where(
          and(
            eq(studentGuardians.studentId, input.studentId),
            eq(studentGuardians.guardianId, guardian.id),
            isNull(studentGuardians.endedOn),
          ),
        )
        .limit(1);
      if (live) {
        const name = [guardian.firstName, guardian.lastName].filter(Boolean).join(" ");
        throw refuse("CONFLICT", `${name} is already linked to this child.`);
      }
    }
    if (guardian && input.email && input.email !== guardian.email) {
      // The same parent named again with an email: keep the newer one.
      await ex.update(guardians).set({ email: input.email }).where(eq(guardians.id, guardian.id));
      guardian = { ...guardian, email: input.email };
    }
    if (guardian && input.whatsappPhone !== undefined) {
      // The same parent named again: the form's WhatsApp answer is the newer one.
      const whatsappPhone = ownWhatsapp(input.whatsappPhone, guardian.phone);
      if (whatsappPhone !== guardian.whatsappPhone) {
        await ex.update(guardians).set({ whatsappPhone }).where(eq(guardians.id, guardian.id));
        guardian = { ...guardian, whatsappPhone };
      }
    }
    if (!guardian) {
      const [created] = await ex
        .insert(guardians)
        .values({
          organizationId: scope.organizationId,
          firstName: input.firstName,
          lastName: input.lastName ?? null,
          phone: input.phone,
          whatsappPhone: ownWhatsapp(input.whatsappPhone, input.phone),
          email: input.email ?? null,
        })
        .returning();
      if (!created) throw new Error("Failed to save the guardian.");
      guardian = created;
    }

    const [existing] = await ex
      .select()
      .from(studentGuardians)
      .where(
        and(
          eq(studentGuardians.studentId, input.studentId),
          eq(studentGuardians.guardianId, guardian.id),
        ),
      )
      .limit(1);
    if (existing && !existing.endedOn) {
      const name = [guardian.firstName, guardian.lastName].filter(Boolean).join(" ");
      throw refuse("CONFLICT", `${name} is already linked to this child.`);
    }
    const portalOnReopen = input.canAccessPortal ?? true;
    if (existing) {
      // Re-link after a detach: reopen with the new terms rather than
      // stacking a second history row for the same pair.
      await ex
        .update(studentGuardians)
        .set({
          endedOn: null,
          relation: input.relation,
          isPrimary: false,
          isEmergencyContact: input.isEmergencyContact ?? false,
          canAccessPortal: portalOnReopen,
        })
        .where(eq(studentGuardians.id, existing.id));
      if (input.isPrimary) {
        await ex
          .update(studentGuardians)
          .set({ isPrimary: false })
          .where(eq(studentGuardians.studentId, input.studentId));
        await ex
          .update(studentGuardians)
          .set({ isPrimary: true })
          .where(eq(studentGuardians.id, existing.id));
      }
      if (portalOnReopen) {
        await portalAccessService.ensureLink(scope, actorUserId, {
          studentId: input.studentId,
          phone: guardian.phone,
          guardianId: guardian.id,
        }, ex);
      }
      return this.viewFor(scope, input.studentId, guardian.id, ex);
    }

    if (input.isPrimary) {
      await ex
        .update(studentGuardians)
        .set({ isPrimary: false })
        .where(eq(studentGuardians.studentId, input.studentId));
    }

    // Contract defaults (canAccessPortal: true) apply at validation, not
    // here: direct callers (tests, REST) omit the field, and skipping the
    // link on `undefined` would silently strand the login. Default inside.
    const portalOn = input.canAccessPortal ?? true;

    await ex.insert(studentGuardians).values({
      studentId: input.studentId,
      guardianId: guardian.id,
      relation: input.relation,
      isPrimary: input.isPrimary ?? false,
      isEmergencyContact: input.isEmergencyContact ?? false,
      canAccessPortal: portalOn,
    });

    if (portalOn) {
      await portalAccessService.ensureLink(scope, actorUserId, {
        studentId: input.studentId,
        phone: guardian.phone,
        guardianId: guardian.id,
      }, ex);
    }

    return this.viewFor(scope, input.studentId, guardian.id, ex);
  }

  /**
   * `addGuardian` for students made in this same transaction (ADR-124): one
   * guardian each, their first. Who is the same person is decided exactly as
   * `findSamePerson` does, child by child in the order given, so a brother and
   * sister in one batch share one record. Returns the family logins touched.
   */
  async addFirstGuardians(
    tx: Tx,
    scope: DataScope,
    actorUserId: string,
    rows: {
      student: { id: string; firstName: string; lastName: string };
      guardian: Omit<AddGuardianData, "studentId">;
    }[],
  ): Promise<string[]> {
    if (rows.length === 0) return [];
    type Person = {
      id: string | null;
      firstName: string;
      lastName: string | null;
      phone: string;
      email: string | null;
      whatsappPhone: string | null;
      relations: Set<string>;
      changed: boolean;
    };
    const onPhone = await tx
      .select()
      .from(guardians)
      .where(
        and(
          eq(guardians.organizationId, scope.organizationId),
          inArray(guardians.phone, [...new Set(rows.map((r) => r.guardian.phone))]),
        ),
      )
      .orderBy(guardians.id);
    const links =
      onPhone.length === 0
        ? []
        : await tx
            .select({ guardianId: studentGuardians.guardianId, relation: studentGuardians.relation })
            .from(studentGuardians)
            .where(inArray(studentGuardians.guardianId, onPhone.map((g) => g.id)));
    const people: Person[] = onPhone.map((g) => ({
      id: g.id,
      firstName: g.firstName,
      lastName: g.lastName,
      phone: g.phone,
      email: g.email,
      whatsappPhone: g.whatsappPhone,
      relations: new Set(links.filter((l) => l.guardianId === g.id).map((l) => l.relation)),
      changed: false,
    }));
    const key = (name: string) => name.trim().toLowerCase();

    const chosen = rows.map(({ guardian: input }) => {
      const here = people.filter((p) => p.phone === input.phone);
      let person =
        here.find((p) => p.relations.has(input.relation)) ??
        here.find((p) => key(p.firstName) === key(input.firstName));
      if (person) {
        if (input.email && input.email !== person.email) {
          person.email = input.email;
          person.changed = true;
        }
        if (input.whatsappPhone !== undefined) {
          const whatsappPhone = ownWhatsapp(input.whatsappPhone, person.phone);
          if (whatsappPhone !== person.whatsappPhone) {
            person.whatsappPhone = whatsappPhone;
            person.changed = true;
          }
        }
      } else {
        person = {
          id: null,
          firstName: input.firstName,
          lastName: input.lastName ?? null,
          phone: input.phone,
          email: input.email ?? null,
          whatsappPhone: ownWhatsapp(input.whatsappPhone, input.phone),
          relations: new Set(),
          changed: false,
        };
        people.push(person);
      }
      person.relations.add(input.relation);
      return person;
    });

    const fresh = people.filter((p) => p.id === null);
    if (fresh.length > 0) {
      const made = await tx
        .insert(guardians)
        .values(
          fresh.map((p) => ({
            organizationId: scope.organizationId,
            firstName: p.firstName,
            lastName: p.lastName,
            phone: p.phone,
            whatsappPhone: p.whatsappPhone,
            email: p.email,
          })),
        )
        .returning({ id: guardians.id, phone: guardians.phone, firstName: guardians.firstName });
      // One new record per phone and name: the same name would have been reused.
      const idOf = new Map(made.map((m) => [`${m.phone}|${key(m.firstName)}`, m.id]));
      for (const p of fresh) p.id = idOf.get(`${p.phone}|${key(p.firstName)}`) ?? null;
    }
    for (const p of people) {
      if (!p.changed || !p.id || fresh.includes(p)) continue;
      await tx
        .update(guardians)
        .set({ email: p.email, whatsappPhone: p.whatsappPhone })
        .where(eq(guardians.id, p.id));
    }

    const linked = rows.map((r, i) => {
      const guardianId = chosen[i]!.id;
      if (!guardianId) throw new Error("Failed to save the guardian.");
      return { ...r, guardianId, phone: chosen[i]!.phone };
    });
    await tx.insert(studentGuardians).values(
      linked.map((l) => ({
        studentId: l.student.id,
        guardianId: l.guardianId,
        relation: l.guardian.relation,
        isPrimary: l.guardian.isPrimary ?? false,
        isEmergencyContact: l.guardian.isEmergencyContact ?? false,
        canAccessPortal: l.guardian.canAccessPortal ?? true,
      })),
    );
    return portalAccessService.linkNewStudents(
      tx,
      scope,
      actorUserId,
      linked
        .filter((l) => l.guardian.canAccessPortal ?? true)
        .map((l) => ({
          studentId: l.student.id,
          name: [l.student.firstName, l.student.lastName].filter(Boolean).join(" "),
          phone: l.phone,
          guardianId: l.guardianId,
        })),
    );
  }

  /**
   * `updateGuardian` for several children in one save (ADR-125), for corrections
   * that leave the phone alone: name, WhatsApp, relation. A new phone moves logins
   * and goes through `updateGuardian`. In the order given: the last word on a
   * parent two children share is the one kept.
   */
  async correctMany(
    rows: {
      relationId: string;
      guardianId: string;
      phone: string;
      firstName?: string;
      lastName?: string | null;
      whatsappPhone?: string | null;
      relation?: UpdateGuardianData["relation"];
    }[],
  ) {
    await db.transaction(async (tx) => {
      const writes: PromiseLike<unknown>[] = [];
      for (const r of rows) {
        const patch: Partial<typeof guardians.$inferInsert> = {};
        if (r.firstName !== undefined) patch.firstName = r.firstName;
        if (r.lastName !== undefined) patch.lastName = r.lastName;
        if (r.whatsappPhone !== undefined) patch.whatsappPhone = ownWhatsapp(r.whatsappPhone, r.phone);
        if (Object.keys(patch).length > 0) {
          writes.push(tx.update(guardians).set(patch).where(eq(guardians.id, r.guardianId)));
        }
        if (r.relation !== undefined) {
          writes.push(
            tx.update(studentGuardians).set({ relation: r.relation }).where(eq(studentGuardians.id, r.relationId)),
          );
        }
      }
      await Promise.all(writes);
    });
  }

  /**
   * Corrects contact truth. A phone change moves the login: the old link is
   * revoked (unless the household still rides those digits) and the new
   * digits gain a pending link. Switching portal access off revokes that
   * guardian's links for the student; switching it on re-pends them.
   */
  async updateGuardian(scope: DataScope, actorUserId: string, input: UpdateGuardianData) {
    const schoolId = requireSchoolId(scope);
    const [student] = await db
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.id, input.studentId), eq(students.schoolId, schoolId)));
    if (!student) return null;

    const [relation] = await db
      .select()
      .from(studentGuardians)
      .where(
        and(
          eq(studentGuardians.studentId, input.studentId),
          eq(studentGuardians.guardianId, input.guardianId),
        ),
      )
      .limit(1);
    if (!relation) return null;

    const [guardian] = await db
      .select()
      .from(guardians)
      .where(
        and(
          eq(guardians.id, input.guardianId),
          eq(guardians.organizationId, scope.organizationId),
        ),
      )
      .limit(1);
    if (!guardian) return null;

    const oldPhone = guardian.phone;
    const phoneMoves = input.phone !== undefined && input.phone !== oldPhone;
    // The guardian record is shared by siblings, so a phone correction moves
    // the login for EVERY child this guardian is live on, not only the one
    // being edited. Liveness is read BEFORE the contact edit: the
    // shared-household check must see who rode the OLD digits, not the
    // already-corrected ones (reading after the update would find the new
    // digits "still riding" and wrongly spare the stale link).
    const moves = phoneMoves
      ? await this.childrenToMove(scope, guardian.id, input.studentId, oldPhone)
      : [];
    const patch: Partial<typeof guardians.$inferInsert> = {};
    if (input.firstName !== undefined) patch.firstName = input.firstName;
    if (input.lastName !== undefined) patch.lastName = input.lastName;
    if (input.phone !== undefined) patch.phone = input.phone;
    if (input.email !== undefined) patch.email = input.email;
    if (input.whatsappPhone !== undefined || input.phone !== undefined) {
      const whatsappPhone = ownWhatsapp(
        input.whatsappPhone !== undefined ? input.whatsappPhone : guardian.whatsappPhone,
        input.phone ?? oldPhone,
      );
      if (whatsappPhone !== guardian.whatsappPhone) patch.whatsappPhone = whatsappPhone;
    }

    const relationPatch: Partial<typeof studentGuardians.$inferInsert> = {};
    if (input.relation !== undefined) relationPatch.relation = input.relation;
    if (input.isEmergencyContact !== undefined) {
      relationPatch.isEmergencyContact = input.isEmergencyContact;
    }
    if (input.canAccessPortal !== undefined) {
      relationPatch.canAccessPortal = input.canAccessPortal;
    }
    if (input.isPrimary !== undefined) relationPatch.isPrimary = input.isPrimary;
    await db.transaction(async (tx) => {
      await this.lockParents(tx, input.studentId);
      if (input.isPrimary) {
        const [open] = await tx
          .select({ id: studentGuardians.id })
          .from(studentGuardians)
          .where(and(eq(studentGuardians.id, relation.id), isNull(studentGuardians.endedOn)));
        if (!open) throw refuse("CONFLICT", "They were taken off this child, so they can't be the main parent. Add them again first.");
        await tx
          .update(studentGuardians)
          .set({ isPrimary: false })
          .where(eq(studentGuardians.studentId, input.studentId));
      }
      if (Object.keys(patch).length > 0) {
        await tx.update(guardians).set(patch).where(eq(guardians.id, guardian.id));
      }
      if (Object.keys(relationPatch).length > 0) {
        await tx.update(studentGuardians).set(relationPatch).where(eq(studentGuardians.id, relation.id));
      }
    });

    const newPhone = input.phone ?? oldPhone;
    const portalOn = input.canAccessPortal ?? relation.canAccessPortal;

    if (newPhone !== oldPhone) {
      // Each child's old link goes — unless ANOTHER guardian of THAT child
      // genuinely shared the old digits (checked pre-edit, per child). The
      // new digits belong to a different user entirely and can never protect
      // the old login. Then each portal-enabled relation pends the new one.
      const [oldLogin] = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.username, oldPhone))
        .limit(1);
      for (const child of moves) {
        const edited = child.studentId === input.studentId;
        if (oldLogin && !child.sharedOld) {
          await portalAccessService.revokeLink(child.scope, actorUserId, {
            studentId: child.studentId,
            userId: oldLogin.id,
            reason: "Guardian phone corrected.",
          });
        }
        if (edited ? portalOn : child.canAccessPortal) {
          await portalAccessService.ensureLink(child.scope, actorUserId, {
            studentId: child.studentId,
            phone: newPhone,
            guardianId: guardian.id,
          });
        }
      }
    } else if (input.canAccessPortal !== undefined) {
      const [login] = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.username, newPhone))
        .limit(1);
      if (!portalOn && login) {
        await this.revokeUnlessShared(scope, actorUserId, input.studentId, login.id, []);
      } else if (portalOn) {
        await portalAccessService.ensureLink(scope, actorUserId, {
          studentId: input.studentId,
          phone: newPhone,
          guardianId: guardian.id,
        });
      }
    }

    return this.viewFor(scope, input.studentId, guardian.id);
  }

  /**
   * Closes a relation (custody change, correction): stamps `endedOn`,
   * switches portal access off, and revokes that guardian's links unless
   * the digits are still genuinely shared. History, never delete.
   */
  async detachGuardian(scope: DataScope, actorUserId: string, input: DetachGuardianData) {
    const schoolId = requireSchoolId(scope);
    const [student] = await db
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.id, input.studentId), eq(students.schoolId, schoolId)));
    if (!student) return null;

    const [relation] = await db
      .select()
      .from(studentGuardians)
      .where(
        and(
          eq(studentGuardians.studentId, input.studentId),
          eq(studentGuardians.guardianId, input.guardianId),
        ),
      )
      .limit(1);
    if (!relation) return null;

    const [guardian] = await db
      .select()
      .from(guardians)
      .where(eq(guardians.id, input.guardianId))
      .limit(1);

    await db.transaction(async (tx) => {
      await this.lockParents(tx, input.studentId);
      const [ended] = await tx
        .update(studentGuardians)
        .set({ endedOn: todayIst(), canAccessPortal: false, isPrimary: false })
        // Already taken off: the day it happened stays as it was.
        .where(and(eq(studentGuardians.id, relation.id), isNull(studentGuardians.endedOn)))
        .returning({ id: studentGuardians.id });
      if (!ended) return;
      const left = await tx
        .select({ id: studentGuardians.id, isPrimary: studentGuardians.isPrimary })
        .from(studentGuardians)
        .where(and(eq(studentGuardians.studentId, input.studentId), isNull(studentGuardians.endedOn)))
        .orderBy(asc(studentGuardians.createdAt), asc(studentGuardians.id));
      // The main parent left: the one linked longest takes their place.
      if (relation.isPrimary && left[0] && !left.some((l) => l.isPrimary)) {
        await tx.update(studentGuardians).set({ isPrimary: true }).where(eq(studentGuardians.id, left[0].id));
      }
    });

    if (guardian) {
      const [login] = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.username, guardian.phone))
        .limit(1);
      if (login) {
        // The closing guardian's own digits are no longer a keeper: any
        // OTHER live relation on the same digits still protects the login.
        const live = await this.liveRelations(input.studentId);
        const shared = live.some(
          (row) => row.guardianId !== input.guardianId && row.phone === guardian.phone,
        );
        if (!shared) {
          await portalAccessService.revokeLink(atSchoolLevel(scope), actorUserId, {
            studentId: input.studentId,
            userId: login.id,
            reason: input.reason ?? "Guardian detached.",
          });
        }
      }
    }

    return this.viewFor(scope, input.studentId, input.guardianId);
  }

  /** One student's guardians with each login state inline (profile read). */
  async listForStudent(scope: DataScope, studentId: string): Promise<GuardianViewRow[]> {
    const schoolId = requireSchoolId(scope);
    const [student] = await db
      .select({ id: students.id })
      .from(students)
      .where(
        and(
          eq(students.id, studentId),
          eq(students.schoolId, schoolId),
          scopeWhere([scope], STUDENT_SCOPE_COLUMNS),
        ),
      );
    if (!student) return [];

    const rows = await db
      .select({
        guardian: guardians,
        relation: studentGuardians,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(eq(studentGuardians.studentId, studentId));

    // The list cannot contain nulls: every row here is a relation that
    // exists, which is exactly the row `viewFor` reads. The filter is the
    // compiler's proof of it, not a runtime hope.
    const views: GuardianViewRow[] = [];
    for (const row of rows) {
      const view = await this.viewFor(scope, studentId, row.guardian.id);
      if (view) views.push(view);
    }
    views.sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return a.firstName.localeCompare(b.firstName);
    });
    return views;
  }

  private async viewFor(
    scope: DataScope,
    studentId: string,
    guardianId: string,
    ex: Executor = db,
  ): Promise<GuardianViewRow | null> {
    const [row] = await ex
      .select({
        guardian: guardians,
        relation: studentGuardians,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(
        and(
          eq(studentGuardians.studentId, studentId),
          eq(studentGuardians.guardianId, guardianId),
          eq(guardians.organizationId, scope.organizationId),
        ),
      )
      .limit(1);
    if (!row) return null;

    // A corrected phone leaves the old (revoked) row beside the new
    // pending one under the same guardianId: prefer live ranks — active,
    // then pending, then revoked history. (Postgres sorts nulls last, so
    // the nulls-first rank is spelled out, not assumed.)
    const [link] = await ex
      .select({
        userId: studentPortalAccess.userId,
        username: user.username,
        isActive: studentPortalAccess.isActive,
      })
      .from(studentPortalAccess)
      .innerJoin(user, eq(studentPortalAccess.userId, user.id))
      .where(
        and(
          eq(studentPortalAccess.studentId, studentId),
          eq(studentPortalAccess.guardianId, guardianId),
        ),
      )
      .orderBy(
        desc(isNull(studentPortalAccess.revokedAt)),
        desc(studentPortalAccess.isActive),
      )
      .limit(1);

    let hasCredential = false;
    if (link) {
      const [cred] = await ex
        .select({ id: account.id })
        .from(account)
        .where(
          and(eq(account.userId, link.userId), eq(account.providerId, "credential")),
        )
        .limit(1);
      hasCredential = Boolean(cred);
    }

    return {
      id: row.guardian.id,
      firstName: row.guardian.firstName,
      lastName: row.guardian.lastName,
      relation: row.relation.relation,
      phone: row.guardian.phone,
      whatsappPhone: row.guardian.whatsappPhone,
      email: row.guardian.email,
      isPrimary: row.relation.isPrimary,
      isEmergencyContact: row.relation.isEmergencyContact,
      canAccessPortal: row.relation.canAccessPortal,
      endedOn: row.relation.endedOn,
      portal: link
        ? {
            username: link.username ?? "",
            isActive: link.isActive,
            hasCredential,
          }
        : null,
    };
  }
}

export const guardianService = new GuardianService();

/**
 * The WhatsApp number worth storing (ADR-096): null when there is none or it
 * is the login phone, so "WhatsApp on this number" stays true after a phone fix.
 */
function ownWhatsapp(whatsapp: string | null | undefined, phone: string): string | null {
  return whatsapp && whatsapp !== phone ? whatsapp : null;
}
