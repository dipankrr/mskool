import type { DataScope } from "@repo/authz";
import { fitPeriods, matchClasses, starterFees, type ApplyFeesOutput, type FeeFrequency, type TemplateDraft } from "@repo/contracts/setup-template";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeHeads,
  feeLinePeriods,
  feeSessionSettings,
  feeStructureLines,
  feeStructures,
  feeStructureSections,
  lateFeeRules,
  sections,
  terms,
} from "@repo/db/schema";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { todayInIst } from "./enrollment-status";
import { currentBreakup, savedBreakups } from "./fee-breakup";
import { monthKey, monthsBetween, periodOptions } from "./fees-maths";
import { refuse } from "./service-error";

/**
 * The Fees tab of the setup draft (ADR-087): another branch's fees read into
 * it, and the checked draft written out as fee types, months and due day, and
 * a plan for each class.
 *
 * Creating merges, like the rest of the draft: a fee type is matched by name,
 * and a class that already has a plan this session keeps it. Billing is never
 * started here; the school does that itself.
 */

type Fees = TemplateDraft["fees"];
type Session = { id: string; startDate: string; endDate: string };
type Period = ReturnType<typeof periodOptions>[number];

const norm = (s: string) => s.trim().toLowerCase();
const money = (n: number) => n.toFixed(2);
const keysOf = (s: Session) => monthsBetween(s.startDate, s.endDate).map((m) => monthKey(m.year, m.month));

/**
 * The periods a fee charges when nobody picked them one by one: every one, or
 * those holding a month the school charges. The same rule as adding a fee to a
 * plan by hand (`FeesService.syncSchedule`).
 */
function usualPeriods(frequency: FeeFrequency, options: Period[], charged: readonly string[]): Set<string> {
  const all = new Set(options.map((o) => o.key));
  if (frequency === "once" || charged.length === 0) return all;
  const on = new Set(charged);
  const keys = options.filter((o) => monthsBetween(o.startDate, o.endDate).some((m) => on.has(monthKey(m.year, m.month)))).map((o) => o.key);
  return keys.length ? new Set(keys) : all;
}

const plansOf = (schoolId: string, yearId: string) =>
  and(eq(feeStructures.schoolId, schoolId), eq(feeStructures.academicYearId, yearId), eq(feeStructures.isActive, true));
const settingsOf = (schoolId: string, yearId: string) =>
  and(eq(feeSessionSettings.schoolId, schoolId), eq(feeSessionSettings.academicYearId, yearId));

/** A copied breakup, while it still adds up: the draft may have given the fee a new price. */
function draftBreakups(line: Fees["plans"][number]["lines"][number], now: string) {
  const sum = (line.breakup ?? []).reduce((n, part) => n + Math.round(part.amount * 100), 0);
  const priced = line.periods?.[0] ?? line.amount;
  if (line.frequency !== "once" || sum === 0 || sum !== Math.round(line.amount * 100) || priced !== line.amount) return [];
  const parts = line.breakup!.map((part) => ({ name: part.name, amount: money(part.amount) }));
  return savedBreakups([], parts, { frequency: line.frequency, amount: money(line.amount) }, now);
}

/** The value most of them have. */
function commonest<T extends string>(values: T[], fallback: T): T {
  const n = new Map<T, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
}

export const setupFeesService = {
  /** Another branch's fees as the draft holds them. The caller has checked the right to read them. */
  async readFees(organizationId: string, schoolId: string, session: Session): Promise<{ fees: Fees; left: string[] }> {
    const [allHeads, plans, [settings], late, termRows, classRows, sectionRows] = await Promise.all([
      db
        .select()
        .from(feeHeads)
        .where(and(eq(feeHeads.schoolId, schoolId), eq(feeHeads.organizationId, organizationId), eq(feeHeads.isSystem, false)))
        .orderBy(asc(feeHeads.createdAt)),
      db.select().from(feeStructures).where(plansOf(schoolId, session.id)).orderBy(asc(feeStructures.createdAt)),
      db.select().from(feeSessionSettings).where(settingsOf(schoolId, session.id)),
      db
        .select()
        .from(lateFeeRules)
        .where(and(eq(lateFeeRules.schoolId, schoolId), eq(lateFeeRules.isActive, true)))
        .orderBy(desc(lateFeeRules.effectiveFrom)),
      db.select().from(terms).where(eq(terms.academicYearId, session.id)).orderBy(asc(terms.sequenceNumber)),
      db
        .select({ id: classes.id, name: classes.name })
        .from(classes)
        .where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true))),
      db.select({ id: sections.id, name: sections.name }).from(sections).where(eq(sections.academicYearId, session.id)),
    ]);
    const planIds = plans.map((p) => p.id);
    const [lines, links] = await Promise.all([
      planIds.length ? db.select().from(feeStructureLines).where(inArray(feeStructureLines.feeStructureId, planIds)) : [],
      planIds.length ? db.select().from(feeStructureSections).where(inArray(feeStructureSections.feeStructureId, planIds)) : [],
    ]);
    const lineIds = lines.map((l) => l.id);
    const periodRows = lineIds.length ? await db.select().from(feeLinePeriods).where(inArray(feeLinePeriods.feeStructureLineId, lineIds)) : [];

    // A retired type still on a live plan comes too: leaving it out would quietly drop its amounts.
    const used = new Set(lines.map((l) => l.feeHeadId));
    const heads = allHeads.filter((h) => h.isActive || used.has(h.id));
    // Two types told apart only by capitals ("Exam fee", "Exam Fee") stay two.
    const headName = new Map<string, string>();
    for (const h of heads) {
      const taken = new Set([...headName.values()].map(norm));
      let name = h.name;
      for (let i = 2; taken.has(norm(name)); i++) name = `${h.name} (${i})`;
      headName.set(h.id, name);
    }
    // The school-wide late fee in force today: not one that has ended or is yet to start.
    const today = todayInIst();
    const live = late.filter((r) => r.effectiveTo === null || r.effectiveTo >= today);
    const rule = live.find((r) => r.feeStructureId === null && r.effectiveFrom <= today);
    const left: string[] = [];
    if (live.some((r) => r.feeStructureId !== null)) left.push("Late fee rules made for one plan only.");
    if (live.some((r) => r.feeStructureId === null && r.effectiveFrom > today)) left.push("A change of late fee that starts later.");
    const months = keysOf(session);
    const charged = settings?.chargedMonths ?? [];
    const shape = { startDate: session.startDate, endDate: session.endDate, terms: termRows };
    const dueDay = settings?.dueDay ?? 1;

    const draftLine = (l: (typeof lines)[number]) => {
      const options = periodOptions(l.frequency, shape, dueDay);
      const own = new Map(periodRows.filter((p) => p.feeStructureLineId === l.id).map((p) => [p.periodKey, Number(p.amount)]));
      const amounts = options.map((o) => own.get(o.key) ?? null);
      const usual = usualPeriods(l.frequency, options, charged);
      const amount = Number(l.amount);
      const plain = own.size === 0 || options.every((o, i) => amounts[i] === (usual.has(o.key) ? amount : null));
      const due = new Map(periodRows.filter((p) => p.feeStructureLineId === l.id && p.dueDateEdited).map((p) => [p.periodKey, p.dueDate]));
      return {
        type: headName.get(l.feeHeadId)!,
        frequency: l.frequency,
        whoPays: l.whoPays,
        amount,
        ...(currentBreakup(l.breakups).length ? { breakup: currentBreakup(l.breakups).map((part) => ({ name: part.name, amount: Number(part.amount) })) } : {}),
        periods: plain ? null : amounts,
        ...(due.size ? { dueDates: options.map((o) => due.get(o.key) ?? null) } : {}),
      };
    };

    const types: Fees["types"] = [];
    for (const h of heads) {
      const own = lines.filter((l) => l.feeHeadId === h.id);
      types.push({
        name: headName.get(h.id)!,
        category: h.category,
        ...(h.partOfAdmission ? { partOfAdmission: true } : {}),
        shortCode: h.shortCode,
        description: h.description,
        taxPercentage: h.isTaxable && h.taxPercentage !== null ? Number(h.taxPercentage) : null,
        frequency: commonest(own.map((l) => l.frequency), h.category === "one_time" ? "once" : "monthly"),
        whoPays: commonest(own.map((l) => l.whoPays), "everyone"),
      });
    }

    const fees: Fees = {
      on: true,
      dueDay,
      months: charged.map((k) => months.indexOf(k)).filter((i) => i >= 0),
      lateFee: rule
        ? {
            gracePeriodDays: rule.gracePeriodDays,
            calculationType: rule.calculationType,
            value: Number(rule.value),
            maxLateFee: rule.maxLateFee === null ? null : Number(rule.maxLateFee),
            applyPer: rule.applyPer,
          }
        : null,
      // A branch that never set fees up: start from the usual two, not an empty table.
      types: types.length ? types : starterFees().types,
      plans: plans.flatMap((p) => {
        const cls = classRows.find((c) => c.id === p.classId);
        const own = lines.filter((l) => l.feeStructureId === p.id).map(draftLine);
        if (!cls || own.length === 0) return [];
        const names = links.filter((l) => l.feeStructureId === p.id).flatMap((l) => sectionRows.find((s) => s.id === l.sectionId)?.name ?? []);
        return [{ className: cls.name, name: p.name, sections: names, lines: own }];
      }),
    };
    return { fees, left };
  },

  /** Writes the draft's fees. Run after the classes, sections and terms exist. */
  async applyFees(scope: DataScope, userId: string, draft: TemplateDraft): Promise<ApplyFeesOutput> {
    const schoolId = requireSchoolId(scope);
    const tenant = { organizationId: scope.organizationId, schoolId };
    const fees = draft.fees;
    if (!fees.on) return { feeTypes: 0, plans: 0, skipped: [] };
    const [year] = await db
      .select({ id: academicYears.id, startDate: academicYears.startDate, endDate: academicYears.endDate })
      .from(academicYears)
      .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)));
    if (!year) throw refuse("BAD_REQUEST", "Create the session first: fee plans belong to a session.");

    const [heads, ourPlans, [settings], ourLate, ourClasses, ourSections, termRows] = await Promise.all([
      db.select({ id: feeHeads.id, name: feeHeads.name, category: feeHeads.category, isActive: feeHeads.isActive }).from(feeHeads).where(eq(feeHeads.schoolId, schoolId)),
      db.select({ classId: feeStructures.classId }).from(feeStructures).where(plansOf(schoolId, year.id)),
      db.select().from(feeSessionSettings).where(settingsOf(schoolId, year.id)),
      db.select({ id: lateFeeRules.id }).from(lateFeeRules).where(and(eq(lateFeeRules.schoolId, schoolId), eq(lateFeeRules.isActive, true))).limit(1),
      db
        .select({ id: classes.id, name: classes.name, order: classes.numericOrder })
        .from(classes)
        .where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true))),
      db
        .select({ id: sections.id, classId: sections.classId, name: sections.name })
        .from(sections)
        .where(and(eq(sections.academicYearId, year.id), eq(sections.status, "active"))),
      db.select().from(terms).where(eq(terms.academicYearId, year.id)).orderBy(asc(terms.sequenceNumber)),
    ]);

    const months = keysOf(year);
    const picked = [...new Set(fees.months)].sort((a, b) => a - b).flatMap((i) => months[i] ?? []);
    // What the school already chose wins. A row with no months in it was only
    // made for something else (fees taken before mskool), so nothing was chosen.
    const chosen = Boolean(settings && (settings.chargedMonths.length > 0 || ourPlans.length > 0));
    const dueDay = chosen ? settings!.dueDay : fees.dueDay;
    const charged = chosen ? settings!.chargedMonths : picked;
    const shape = { startDate: year.startDate, endDate: year.endDate, terms: termRows };
    // An optional type (transport) is never on a plan: students opt in to it as a service.
    const onPlans = new Set(fees.types.filter((t) => t.category !== "optional").map((t) => norm(t.name)));
    // One this school already offers as a service isn't put on everyone's plan.
    const services = new Set(heads.filter((h) => h.category === "optional").map((h) => norm(h.name)));
    /** The line's prices over this session's own periods; null where it isn't charged. */
    const priced = (line: Fees["plans"][number]["lines"][number]) => {
      const options = periodOptions(line.frequency, shape, dueDay);
      const usual = usualPeriods(line.frequency, options, charged);
      const own = line.periods ? fitPeriods(line.periods, options.length, line.amount) : null;
      const dues = line.dueDates?.length === options.length ? line.dueDates : null;
      return options.map((o, i) => ({ ...o, amount: own ? own[i]! : usual.has(o.key) ? line.amount : null, due: dues?.[i] ?? null }));
    };

    const skipped: ApplyFeesOutput["skipped"] = [];
    const planned = new Set(ourPlans.map((p) => p.classId));
    const coming: { plan: Fees["plans"][number]; classId: string; sectionIds: string[] }[] = [];
    const classOf = matchClasses(ourClasses, draft.classes);
    for (const raw of fees.plans) {
      if (raw.lines.some((l) => onPlans.has(norm(l.type)) && services.has(norm(l.type)))) skipped.push({ name: raw.className, why: "optional" });
      // A fee with every month switched off charges nothing, so it isn't on the plan.
      const plan = { ...raw, lines: raw.lines.filter((l) => onPlans.has(norm(l.type)) && !services.has(norm(l.type)) && priced(l).some((p) => p.amount !== null)) };
      if (plan.lines.length === 0) continue;
      // The class the draft's class became, matched as applyTemplate did.
      const drafted = draft.classes.find((c) => norm(c.name) === norm(plan.className))?.name;
      const cls = ourClasses.find((c) => c.id === (drafted && classOf.get(drafted)));
      if (!cls) {
        skipped.push({ name: plan.className, why: "no_class" });
        continue;
      }
      if (planned.has(cls.id)) {
        skipped.push({ name: cls.name, why: "has_plan" });
        continue;
      }
      // A plan for some sections needs those sections here, or it would bill the whole class.
      const wanted = plan.sections.map(norm);
      const sectionIds = ourSections.filter((s) => s.classId === cls.id && wanted.includes(norm(s.name))).map((s) => s.id);
      if (wanted.length > 0 && sectionIds.length === 0) {
        skipped.push({ name: `${plan.className} (${plan.sections.join(", ")})`, why: "sections" });
        continue;
      }
      coming.push({ plan, classId: cls.id, sectionIds });
    }

    return db.transaction(async (tx) => {
      const headId = new Map(heads.map((h) => [norm(h.name), h.id]));
      const retired = heads.filter((h) => !h.isActive && fees.types.some((t) => norm(t.name) === norm(h.name))).map((h) => h.id);
      if (retired.length) await tx.update(feeHeads).set({ isActive: true }).where(inArray(feeHeads.id, retired));
      const fresh = fees.types.filter((t) => !headId.has(norm(t.name)));
      if (fresh.length) {
        const rows = await tx
          .insert(feeHeads)
          .values(
            fresh.map((t) => ({
              ...tenant,
              name: t.name,
              shortCode: t.shortCode || null,
              description: t.description || null,
              category: t.category,
              partOfAdmission: t.partOfAdmission ?? false,
              isTaxable: t.taxPercentage != null,
              taxPercentage: t.taxPercentage != null ? String(t.taxPercentage) : null,
              createdBy: userId,
            })),
          )
          .returning({ id: feeHeads.id, name: feeHeads.name });
        for (const r of rows) headId.set(norm(r.name), r.id);
      }

      if (!settings) await tx.insert(feeSessionSettings).values({ ...tenant, academicYearId: year.id, dueDay, chargedMonths: picked });
      else if (!chosen) await tx.update(feeSessionSettings).set({ dueDay, chargedMonths: picked }).where(settingsOf(schoolId, year.id));
      if (fees.lateFee && fees.lateFee.value > 0 && ourLate.length === 0) {
        const r = fees.lateFee;
        await tx.insert(lateFeeRules).values({
          ...tenant,
          gracePeriodDays: r.gracePeriodDays,
          calculationType: r.calculationType,
          value: money(r.value),
          maxLateFee: r.maxLateFee === null ? null : money(r.maxLateFee),
          applyPer: r.applyPer,
          effectiveFrom: year.startDate,
          createdBy: userId,
        });
      }
      if (coming.length === 0) return { feeTypes: fresh.length, plans: 0, skipped };

      const made = await tx
        .insert(feeStructures)
        .values(coming.map((c) => ({ ...tenant, academicYearId: year.id, classId: c.classId, name: c.plan.name, createdBy: userId })))
        .returning({ id: feeStructures.id, classId: feeStructures.classId, name: feeStructures.name });
      const idOf = (c: (typeof coming)[number]) => made.find((m) => m.classId === c.classId && m.name === c.plan.name)!.id;
      const links = coming.flatMap((c) => c.sectionIds.map((sectionId) => ({ feeStructureId: idOf(c), sectionId })));
      if (links.length) await tx.insert(feeStructureSections).values(links);

      const lines = coming.flatMap((c) => c.plan.lines.map((line) => ({ line, feeStructureId: idOf(c), feeHeadId: headId.get(norm(line.type))! })));
      const now = new Date().toISOString();
      const rows = await tx
        .insert(feeStructureLines)
        .values(
          lines.map((l) => ({
            ...tenant,
            feeStructureId: l.feeStructureId,
            feeHeadId: l.feeHeadId,
            frequency: l.line.frequency,
            amount: money(l.line.amount),
            whoPays: l.line.whoPays,
            breakups: draftBreakups(l.line, now),
          })),
        )
        .returning({ id: feeStructureLines.id, feeStructureId: feeStructureLines.feeStructureId, feeHeadId: feeStructureLines.feeHeadId });

      const periods = lines.flatMap((l) => {
        const feeStructureLineId = rows.find((r) => r.feeStructureId === l.feeStructureId && r.feeHeadId === l.feeHeadId)!.id;
        return priced(l.line).flatMap((o) => {
          const { amount } = o;
          if (amount === null) return [];
          const due = o.due !== null && o.due >= year.startDate && o.due <= year.endDate ? o.due : null;
          return [
            {
              ...tenant,
              feeStructureLineId,
              periodKey: o.key,
              label: o.label,
              startDate: o.startDate,
              endDate: o.endDate,
              dueDate: due ?? o.dueDate,
              dueDateEdited: due !== null && due !== o.dueDate,
              termId: o.termId,
              amount: money(amount),
              amountEdited: amount !== l.line.amount,
            },
          ];
        });
      });
      if (periods.length) await tx.insert(feeLinePeriods).values(periods);
      return { feeTypes: fresh.length, plans: coming.length, skipped };
    });
  },
};
