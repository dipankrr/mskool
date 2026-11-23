import { trpc } from "../../../lib/trpc";
import { useExamScope } from "../use-exam-data";

/**
 * RESULTS v2 SETUP (ADR-079) — reads and writes for named pass rules, the
 * year's defaults and how each term or final result is made. Every write
 * refreshes what it touches and the class results that read it; nothing is
 * shown as saved before the server answers.
 */

const STALE = 60_000;

export function useSetupArgs() {
  const scope = useExamScope();
  return {
    scope,
    args: { organizationId: scope.organizationId ?? "", schoolId: scope.schoolId ?? "" },
    yearId: scope.academicYear?.id ?? "",
    ready: scope.ready && Boolean(scope.organizationId) && Boolean(scope.schoolId) && Boolean(scope.academicYear?.id),
  };
}

export function usePassRules() {
  const { scope, args, ready } = useSetupArgs();
  // The procedure takes no fields of its own; the empty object confuses the inferred input.
  return trpc.exam.resultsV2.passRules.list.useQuery(args as never, { enabled: ready && scope.canRead, staleTime: STALE });
}

export function useYearDefaults() {
  const { scope, args, yearId, ready } = useSetupArgs();
  return trpc.exam.resultsV2.defaults.useQuery({ ...args, academicYearId: yearId }, { enabled: ready && scope.canRead, staleTime: STALE });
}

export function useSetupClasses() {
  const { scope, args, ready } = useSetupArgs();
  return trpc.academic.class.list.useQuery(args, { enabled: ready && scope.canReadClasses, staleTime: 300_000 });
}

export function useSetupSubjects() {
  const { scope, args, ready } = useSetupArgs();
  return trpc.subject.list.useQuery(args, { enabled: ready && scope.canReadSubjects, staleTime: 300_000 });
}

export function useSetupTerms() {
  const { scope, args, yearId, ready } = useSetupArgs();
  return trpc.academic.term.list.useQuery({ ...args, academicYearId: yearId }, { enabled: ready && scope.canRead, staleTime: STALE });
}

export function useSetupExams() {
  const { scope, args, yearId, ready } = useSetupArgs();
  return trpc.exam.exam.list.useQuery({ ...args, academicYearId: yearId }, { enabled: ready && scope.canRead, staleTime: STALE });
}

export function useSetupActions() {
  const { args } = useSetupArgs();
  const utils = trpc.useUtils();
  const refresh = () =>
    Promise.all([
      utils.exam.resultsV2.passRules.list.invalidate(),
      utils.exam.resultsV2.defaults.invalidate(),
      utils.exam.resultsV2.setup.invalidate(),
      utils.exam.resultsV2.class.invalidate(),
    ]);
  const saveRule = trpc.exam.resultsV2.passRules.save.useMutation({ onSuccess: refresh });
  const retireRule = trpc.exam.resultsV2.passRules.deactivate.useMutation({ onSuccess: refresh });
  const preset = trpc.exam.resultsV2.passRules.applyPreset.useMutation({ onSuccess: refresh });
  const saveDefaults = trpc.exam.resultsV2.saveDefaults.useMutation({ onSuccess: refresh });
  const saveSetup = trpc.exam.resultsV2.saveSetup.useMutation({ onSuccess: refresh });
  return { args, saveRule, retireRule, preset, saveDefaults, saveSetup };
}
