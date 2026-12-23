import {
  reportCardDesignSchema,
  saveReportCardTemplateInput,
  type ReportCardDesign,
  type ReportCardTemplateRow,
  type SaveReportCardTemplateInput,
  type UploadRequest,
  type UploadTicket,
} from "@repo/contracts";
import { renderReportCards, type RenderInput, type RenderResult } from "@repo/contracts/report-card-render";
import { REPORT_CARD_STARTERS } from "@repo/contracts/report-card-starters";
import { type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import { academicYears, classes, publishedReportCards, publishedResultSheets, reportCardTemplates, schools, terms } from "@repo/db/schema";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { idCardPrintService } from "./id-card-print.service";
import { idCardService } from "./idcard.service";
import { reportCardFontCss } from "./report-card-fonts";
import { resultNotesService } from "./result-notes.service";
import type { ResultTarget } from "./result-loader";
import { resultsPublishService, type CardSnapshot } from "./results-publish.service";
import { resultsV2Service, type SheetData } from "./results-v2.service";
import { refuse } from "./service-error";
import { schoolLogos } from "./school-logo";
import { storageService } from "./storage.service";

/**
 * REPORT CARD DESIGNS (ADR-080): the school's designs (made on the web) and
 * the data a design is drawn with.
 *
 * - Designs live in `report_card_templates.layout_config`, checked by the
 *   versioned schema on every write and read. Deleting one deactivates it
 *   (hard rule 2). One default per school.
 * - `renderInputs` turns a class's result into the renderer's input, one per
 *   student: their card for this result (the live result in the editor's
 *   preview, the frozen card when printing), the class sheet, the year's
 *   other published results (for "Term 1 beside the final"), and their
 *   details read live (name, parents, photo).
 */

export const designAssetIds = (design: ReportCardDesign) =>
  design.pages.flatMap((p) => [
    p.backgroundAssetId,
    p.guideAssetId,
    ...[...p.header.elements, ...p.footer.elements].map((e) => (e.type === "image" && e.source === "upload" ? e.assetId : null)),
  ]).filter((id): id is string => Boolean(id));

const resultKey = (t: ResultTarget) => (t.kind === "exam" ? `exam:${t.examId}` : t.kind === "term" ? `term:${t.termId}` : "final");

export class ReportCardDesignsService {
  async list(scope: DataScope): Promise<ReportCardTemplateRow[]> {
    const schoolId = requireSchoolId(scope);
    const rows = await db
      .select()
      .from(reportCardTemplates)
      .where(and(eq(reportCardTemplates.schoolId, schoolId), eq(reportCardTemplates.organizationId, scope.organizationId), eq(reportCardTemplates.isActive, true)))
      .orderBy(asc(reportCardTemplates.name));
    const parsed = rows.flatMap((r) => {
      const design = reportCardDesignSchema.safeParse(r.layoutConfig);
      return design.success ? [{ row: r, design: design.data }] : [];
    });
    const refs = await storageService.imageRefs(scope.organizationId, parsed.flatMap((p) => designAssetIds(p.design)));
    return parsed.map(({ row, design }) => ({
      id: row.id,
      name: row.name,
      applicableClassIds: row.applicableClassIds,
      resultKinds: row.resultKinds.filter((k): k is "exam" | "term" | "final" => k === "exam" || k === "term" || k === "final"),
      isDefault: row.isDefault,
      design,
      updatedAt: row.updatedAt,
      images: Object.fromEntries(designAssetIds(design).flatMap((id) => (refs.get(id) ? [[id, refs.get(id)!.url] as const] : []))),
    }));
  }

  /** Creates or replaces a design. The name is unique per school (the index says so, worded here). */
  async save(scope: DataScope, userId: string, raw: SaveReportCardTemplateInput) {
    const schoolId = requireSchoolId(scope);
    const input = saveReportCardTemplateInput.parse(raw);
    const assets = designAssetIds(input.design);
    await storageService.ensureReady(userId, assets);
    try {
      return await db.transaction(async (tx) => {
        if (input.isDefault) {
          await tx.update(reportCardTemplates).set({ isDefault: false }).where(and(eq(reportCardTemplates.schoolId, schoolId), eq(reportCardTemplates.isDefault, true)));
        }
        const values = {
          name: input.name,
          applicableClassIds: input.applicableClassIds,
          resultKinds: input.resultKinds,
          isDefault: input.isDefault,
          layoutConfig: input.design,
        };
        let id = input.id;
        if (id) {
          const [row] = await tx
            .update(reportCardTemplates)
            .set(values)
            .where(and(eq(reportCardTemplates.id, id), eq(reportCardTemplates.schoolId, schoolId), eq(reportCardTemplates.isActive, true)))
            .returning({ id: reportCardTemplates.id });
          if (!row) throw refuse("NOT_FOUND", "That design was not found.");
        } else {
          const [row] = await tx
            .insert(reportCardTemplates)
            .values({ ...values, organizationId: scope.organizationId, schoolId, createdBy: userId })
            .returning({ id: reportCardTemplates.id });
          id = row!.id;
        }
        await storageService.attach(tx, { organizationId: scope.organizationId, purpose: "report_card_asset", parentId: id, userId, objectIds: assets });
        return { id };
      });
    } catch (error) {
      if (String((error as { cause?: { constraint_name?: string } })?.cause?.constraint_name ?? (error as Error).message).includes("report_card_templates_school_name_uq")) {
        throw refuse("CONFLICT", "Another design already has that name.");
      }
      throw error;
    }
  }

  async remove(scope: DataScope, id: string) {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .update(reportCardTemplates)
      .set({ isActive: false, isDefault: false, name: `${id.slice(0, 8)} (removed)` })
      .where(and(eq(reportCardTemplates.id, id), eq(reportCardTemplates.schoolId, schoolId), eq(reportCardTemplates.isActive, true)))
      .returning({ id: reportCardTemplates.id });
    if (!row) throw refuse("NOT_FOUND", "That design was not found.");
    return { id };
  }

  async assetUpload(scope: DataScope, userId: string, file: UploadRequest): Promise<UploadTicket> {
    const schoolId = requireSchoolId(scope);
    const [ticket] = await storageService.createUploads({ organizationId: scope.organizationId, schoolId, purpose: "report_card_asset", parentId: null, uploadedBy: userId, files: [file] });
    if (!ticket) throw new Error("No upload link was created.");
    return ticket;
  }

  /**
   * What a design is drawn with, for every student of a class: `live` for
   * the editor's preview (the result as it stands, shaped exactly like a
   * published card), `published` for printing (frozen cards only; students
   * without one are left out).
   */
  async renderInputs(scope: DataScope, input: { academicYearId: string; classId: string; target: ResultTarget }, mode: "live" | "published") {
    const schoolId = requireSchoolId(scope);
    const [school] = await db
      .select({ name: schools.name, affiliation: schools.affiliationNumber, a1: schools.addressLine1, a2: schools.addressLine2, city: schools.city, state: schools.state, pin: schools.pincode })
      .from(schools)
      .where(and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)));
    if (!school) throw refuse("NOT_FOUND", "School not found.");
    const [year] = await db.select({ name: academicYears.name }).from(academicYears).where(and(eq(academicYears.id, input.academicYearId), eq(academicYears.schoolId, schoolId)));
    if (!year) throw refuse("NOT_FOUND", "That session isn't in this school.");

    const [logos, details, yearTerms, main] = await Promise.all([
      schoolLogos(scope.organizationId, [schoolId]),
      idCardService.cardData(scope, { academicYearId: input.academicYearId, classId: input.classId }),
      db.select({ id: terms.id }).from(terms).where(and(eq(terms.schoolId, schoolId), eq(terms.academicYearId, input.academicYearId))).orderBy(asc(terms.sequenceNumber)),
      mode === "live" ? this.liveMain(scope, input) : this.publishedMain(scope, input),
    ]);
    const studentIds = details.map((d) => d.studentId);

    // The year's other published results for these students, and their class sheets.
    const [others, sheets] = await Promise.all([
      studentIds.length
        ? db
            .select({ studentId: publishedReportCards.studentId, termId: publishedReportCards.termId, examId: publishedReportCards.examId, snapshot: publishedReportCards.snapshotData })
            .from(publishedReportCards)
            .where(and(eq(publishedReportCards.schoolId, schoolId), eq(publishedReportCards.academicYearId, input.academicYearId), eq(publishedReportCards.isCurrent, true), isNull(publishedReportCards.examId), inArray(publishedReportCards.studentId, studentIds)))
        : Promise.resolve([] as { studentId: string; termId: string | null; examId: string | null; snapshot: unknown }[]),
      db
        .select({ termId: publishedResultSheets.termId, resultKind: publishedResultSheets.resultKind, sheet: publishedResultSheets.sheetData })
        .from(publishedResultSheets)
        .where(and(eq(publishedResultSheets.schoolId, schoolId), eq(publishedResultSheets.classId, input.classId), eq(publishedResultSheets.academicYearId, input.academicYearId), eq(publishedResultSheets.isCurrent, true), isNull(publishedResultSheets.examId))),
    ]);
    const sheetOf = new Map(sheets.map((s) => [s.termId ?? "final", s.sheet as RenderResult["sheet"]]));
    const otherOf = (studentId: string, key: string): RenderResult | null => {
      const row = others.find((o) => o.studentId === studentId && (o.termId ?? "final") === key);
      const sheet = sheetOf.get(key);
      return row && sheet ? { card: (row.snapshot as CardSnapshot).card, sheet } : null;
    };
    const address = [school.a1, school.a2, school.city, school.state, school.pin].filter(Boolean).join(", ");

    const inputs: RenderInput[] = details.flatMap((d) => {
      const own = main.cards.get(d.studentId);
      if (!own || !main.sheet) return [];
      const mainResult: RenderResult = { card: own.card, sheet: main.sheet as RenderResult["sheet"] };
      return [
        {
          school: { name: school.name, address: address || null, affiliation: school.affiliation, logoUrl: logos.get(schoolId)?.url ?? null },
          student: {
            studentId: d.studentId,
            name: d.name,
            admissionNumber: d.admissionNumber,
            rollNumber: d.rollNumber,
            className: d.className,
            sectionName: d.sectionName,
            dateOfBirth: d.dateOfBirth,
            fatherName: d.guardianName,
            motherName: d.motherName,
            photoUrl: d.photo?.url ?? null,
          },
          session: year.name,
          issuedAt: own.issuedAt,
          main: mainResult,
          // This result itself stands in for its own term or final when it is one.
          terms: yearTerms.map((t) => (input.target.kind === "term" && input.target.termId === t.id ? mainResult : otherOf(d.studentId, t.id))),
          final: input.target.kind === "final" ? mainResult : otherOf(d.studentId, "final"),
        },
      ];
    });
    // Roll order, as the class list shows it.
    const order = new Map(main.order.map((id, i) => [id, i]));
    inputs.sort((a, b) => (order.get(a.student.studentId) ?? 1e9) - (order.get(b.student.studentId) ?? 1e9));
    const photoIds = Object.fromEntries(details.flatMap((d) => (d.photo ? [[d.studentId, d.photo.id] as const] : [])));
    return { key: resultKey(input.target), inputs, photoIds };
  }

  /**
   * The results that have published cards this session, per class: what the
   * phone's Print screen offers. Two queries.
   */
  async published(scope: DataScope, academicYearId: string) {
    const schoolId = requireSchoolId(scope);
    const rows = await db
      .select({
        classId: publishedResultSheets.classId,
        className: classes.name,
        order: classes.numericOrder,
        kind: publishedResultSheets.resultKind,
        examId: publishedResultSheets.examId,
        termId: publishedResultSheets.termId,
        sheet: publishedResultSheets.sheetData,
        publishedAt: publishedResultSheets.publishedAt,
      })
      .from(publishedResultSheets)
      .innerJoin(classes, eq(classes.id, publishedResultSheets.classId))
      .where(and(eq(publishedResultSheets.schoolId, schoolId), eq(publishedResultSheets.academicYearId, academicYearId), eq(publishedResultSheets.isCurrent, true)))
      .orderBy(asc(classes.numericOrder), asc(classes.name));
    const kindOrder = { exam: 0, term: 1, final: 2 } as const;
    return rows
      .map((r) => ({
        classId: r.classId,
        className: r.className,
        target: (r.kind === "exam" ? { kind: "exam", examId: r.examId! } : r.kind === "term" ? { kind: "term", termId: r.termId! } : { kind: "final" }) as ResultTarget,
        label: (r.sheet as { result?: { label?: string } }).result?.label ?? "",
        publishedAt: r.publishedAt,
        order: r.order,
      }))
      .sort((a, b) => a.order - b.order || a.className.localeCompare(b.className) || kindOrder[b.target.kind] - kindOrder[a.target.kind] || b.publishedAt.getTime() - a.publishedAt.getTime())
      .map(({ order: _order, ...row }) => row);
  }

  /** The design a class's result prints with: one naming this class and result, then the school default, then Classic. */
  pick(designs: ReportCardTemplateRow[], classId: string, kind: ResultTarget["kind"], designId?: string) {
    if (designId) {
      const chosen = designs.find((d) => d.id === designId);
      if (!chosen) throw refuse("NOT_FOUND", "That design is no longer available. Pick another.");
      return chosen;
    }
    const fits = (d: ReportCardTemplateRow) => (d.applicableClassIds.length === 0 || d.applicableClassIds.includes(classId)) && (d.resultKinds.length === 0 || d.resultKinds.includes(kind));
    const named = designs.filter((d) => d.applicableClassIds.includes(classId) && fits(d));
    return named.find((d) => d.isDefault) ?? named[0] ?? designs.find((d) => d.isDefault && fits(d)) ?? designs.find(fits) ?? designs.find((d) => d.isDefault) ?? null;
  }

  /**
   * THE PRINTED CARDS (ADR-080): one class's published cards in the school's
   * design, as finished HTML the phone turns into a PDF (ADR-059). Photos and
   * design images are embedded, so the PDF never waits on a link. Held
   * results are left out and named.
   */
  async document(
    scope: DataScope,
    input: { academicYearId: string; classId: string; target: ResultTarget; designId?: string; studentIds?: string[]; order?: "interleaved" | "fronts-then-backs" },
  ) {
    const schoolId = requireSchoolId(scope);
    const [designs, data] = await Promise.all([this.list(scope), this.renderInputs(scope, input, "published")]);
    const row = this.pick(designs, input.classId, input.target.kind, input.designId);
    const design = row?.design ?? REPORT_CARD_STARTERS.find((s) => s.key === "classic")!.design;
    const wanted = input.studentIds?.length ? data.inputs.filter((i) => input.studentIds!.includes(i.student.studentId)) : data.inputs;
    const notes = await resultNotesService.forResult(db, schoolId, input.academicYearId, input.target, wanted.map((i) => i.student.studentId));
    const held = wanted.filter((i) => notes.holds.has(i.student.studentId));
    const printing = wanted.filter((i) => !notes.holds.has(i.student.studentId));
    if (printing.length === 0) throw refuse("BAD_REQUEST", held.length ? "Every card here is held back." : "No published cards to print here.");
    if (printing.length > 200) throw refuse("BAD_REQUEST", "That's more than 200 cards. Print a section or pick students.");

    const images: Record<string, string> = {};
    await Promise.all(
      designAssetIds(design).map(async (id) => {
        const uri = await idCardPrintService.dataUri(scope.organizationId, id, "asset");
        if (uri) images[id] = uri;
      }),
    );
    const usesPhoto = design.pages.some((p) => [...p.header.elements, ...p.footer.elements].some((e) => e.type === "image" && e.source === "photo"));
    const withPhotos = await inBatches(printing, 8, async (i) => {
      const photoId = usesPhoto ? data.photoIds[i.student.studentId] : undefined;
      const photoUrl = photoId ? await idCardPrintService.dataUri(scope.organizationId, photoId, "photo") : null;
      return { ...i, student: { ...i.student, photoUrl } };
    });
    const out = renderReportCards(design, withPhotos, { images, order: input.order, fontCss: reportCardFontCss(design.style.font) });
    const label = printing[0]!.main.sheet.result.label;
    return {
      html: out.html,
      fileName: `${label} ${printing[0]!.student.className}`.replace(/[^\w -]+/g, "").trim() || "Report cards",
      widthPt: Math.round((out.widthMm * 72) / 25.4),
      heightPt: Math.round((out.heightMm * 72) / 25.4),
      count: printing.length,
      held: held.map((i) => i.student.name),
      designName: row?.name ?? "Classic",
      overflow: new Set(out.overflow.map((o) => o.studentId)).size,
    };
  }

  private async liveMain(scope: DataScope, input: { academicYearId: string; classId: string; target: ResultTarget }) {
    const { view } = await resultsV2Service.build(scope, input);
    const now = new Date().toISOString();
    return {
      sheet: view.sheet as SheetData,
      cards: new Map(view.students.map((s) => [s.studentId, { card: s.card, issuedAt: now }])),
      order: view.students.map((s) => s.studentId),
    };
  }

  private async publishedMain(scope: DataScope, input: { academicYearId: string; classId: string; target: ResultTarget }) {
    const set = await resultsPublishService.currentCards(scope, input);
    return {
      sheet: set.sheet,
      cards: new Map(set.cards.map((c) => [c.studentId, { card: c.snapshot.card, issuedAt: c.publishedAt }])),
      order: set.cards.map((c) => c.studentId),
    };
  }
}

async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(run))));
  return out;
}

export const reportCardDesignsService = new ReportCardDesignsService();
