import { useState } from "react";

import { trpc } from "../../lib/trpc";

/** Every read a change of plan can alter, except the open sheet's own. */
export function useMovedFeesRefresh() {
  const utils = trpc.useUtils();
  return () =>
    Promise.all([
      utils.fees.dashboard.invalidate(),
      utils.fees.assignment.invalidate(),
      utils.fees.installment.invalidate(),
      utils.fees.matrix.invalidate(),
      utils.fees.check.invalidate(),
      utils.fees.correct.oldPrices.invalidate(),
    ]);
}

/**
 * One student's move to another plan, before it is saved: the start and the
 * one-time fees staff chose, and the server's preview of exactly that. Choices
 * start again when the plan or class changes. `plan` is what to save, and is
 * null until the preview on screen is the current one.
 */
export function useMovePlan({
  organizationId,
  schoolId,
  studentId,
  academicYearId,
  feeStructureId,
  toClassId,
  later = false,
}: {
  organizationId: string;
  schoolId: string;
  studentId: string;
  academicYearId: string;
  /** Null while no plan is chosen. */
  feeStructureId: string | null;
  /** The class being corrected to, when it isn't saved yet. */
  toClassId?: string;
  /** Suggest the next start to come, not the whole session. */
  later?: boolean;
}) {
  const key = `${feeStructureId}:${toClassId}`;
  const blank = { key, startsOn: undefined, skipHeads: [] };
  const [stored, setStored] = useState<{
    key: string;
    /** Undefined: the server suggests one. Null: the whole session. */
    startsOn: string | null | undefined;
    skipHeads: string[];
  }>(blank);
  const choice = stored.key === key ? stored : blank;

  const query = trpc.fees.correct.previewMove.useQuery(
    {
      organizationId,
      schoolId,
      studentId,
      academicYearId,
      ...(toClassId ? { toClassId } : {}),
      data: {
        feeStructureId: feeStructureId ?? "",
        skipHeads: choice.skipHeads,
        ...(choice.startsOn !== undefined
          ? { startsOn: choice.startsOn }
          : later
            ? { later: true }
            : {}),
      },
    },
    {
      enabled: feeStructureId !== null,
      staleTime: 0,
      gcTime: 0,
      // The old numbers stay, dimmed, while a new start is worked out.
      placeholderData: (previous) => previous,
    },
  );
  const preview =
    feeStructureId !== null && query.data?.to.id === feeStructureId ? query.data : undefined;
  const settled = preview !== undefined && !query.isFetching && !query.isError;

  return {
    preview,
    busy: query.isFetching,
    error: feeStructureId !== null && query.isError ? query.error : null,
    skipHeads: choice.skipHeads,
    setStart: (startsOn: string | null) => setStored({ ...choice, startsOn }),
    toggleHead: (feeHeadId: string) =>
      setStored({
        ...choice,
        startsOn: choice.startsOn === undefined ? preview?.startsOn : choice.startsOn,
        skipHeads: choice.skipHeads.includes(feeHeadId)
          ? choice.skipHeads.filter((id) => id !== feeHeadId)
          : [...choice.skipHeads, feeHeadId],
      }),
    refetch: () => void query.refetch(),
    /** Drops a start that no longer works and asks the server for one again. */
    startOver: () => {
      setStored(blank);
      void query.refetch();
    },
    plan:
      settled && feeStructureId !== null
        ? {
            feeStructureId,
            startsOn: preview.startsOn,
            skipHeads: choice.skipHeads,
            expected: preview.dueAfter,
          }
        : null,
  };
}

export type MovePlan = ReturnType<typeof useMovePlan>;
