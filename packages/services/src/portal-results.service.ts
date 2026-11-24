import { db } from "@repo/db";
import { publishedReportCards } from "@repo/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";

/**
 * THE PORTAL'S CARDS (hard rule 8): families read `published_report_cards`
 * only, ownership-filtered by the student ids the portal procedure resolved,
 * and only the current version of each card. Kept apart from the staff
 * results code so removing the old result system leaves this door as it was.
 */
export class PortalResultsService {
  /** The portal's card list: ownership-filtered, current-only. */
  async listOwnedCards(studentIds: string[], academicYearId?: string) {
    if (studentIds.length === 0) return [];
    return db
      .select()
      .from(publishedReportCards)
      .where(
        and(
          inArray(publishedReportCards.studentId, studentIds),
          eq(publishedReportCards.isCurrent, true),
          academicYearId ? eq(publishedReportCards.academicYearId, academicYearId) : undefined,
        ),
      )
      .orderBy(desc(publishedReportCards.publishedAt));
  }

  async getOwnedCard(studentIds: string[], cardId: string) {
    if (studentIds.length === 0) return null;
    const [card] = await db
      .select()
      .from(publishedReportCards)
      .where(and(eq(publishedReportCards.id, cardId), inArray(publishedReportCards.studentId, studentIds), eq(publishedReportCards.isCurrent, true)));
    return card ?? null;
  }
}

export const portalResultsService = new PortalResultsService();
