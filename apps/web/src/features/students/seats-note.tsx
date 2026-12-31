"use client";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";

import { admissionCopy as t } from "./admission/copy";

/** "Section A is full" under a section choice. Only a caution: the save still goes through. */
export function SeatsNote({ sectionId, currentSectionId = null }: { sectionId: string | null; currentSectionId?: string | null }) {
  const { scopeArgs, activeSession } = useActiveContext();
  const args = { ...scopeArgs(), academicYearId: activeSession?.id ?? "" };
  // A child already in the section takes no new seat.
  const enabled = Boolean(sectionId) && sectionId !== currentSectionId && Boolean(activeSession);
  const sections = trpc.academic.section.list.useQuery(args, { enabled, staleTime: 30_000 });
  const strength = trpc.academic.section.strength.useQuery(args, { enabled, staleTime: 30_000 });
  const section = enabled ? sections.data?.find((s) => s.id === sectionId) : undefined;
  if (!section?.maxStudents || !strength.data) return null;
  const students = strength.data.find((s) => s.sectionId === section.id)?.students ?? 0;
  if (students < section.maxStudents) return null;
  return (
    <p role="status" className="text-[13px] font-medium text-caution">
      {t.top.full(section.name, students, section.maxStudents)}
    </p>
  );
}
