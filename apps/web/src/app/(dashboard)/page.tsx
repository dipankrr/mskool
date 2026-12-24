"use client";

import {
  ArrowRightIcon,
  Building2Icon,
  CalendarDaysIcon,
  CheckIcon,
  GraduationCapIcon,
  LayersIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type ComponentType } from "react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useClasses } from "@/features/classes/use-classes";
import { HomePage as Home } from "@/features/home/home-page";
import { useSections } from "@/features/sections/use-sections";
import { useActiveContext } from "@/features/session/active-context";
import { copy } from "@/lib/copy";
import { cn } from "@/lib/utils";

/**
 * HOME — a checklist while the school is being set up, the day at school once it is.
 *
 * A newly provisioned organization has no session, so the current-session lookup finds
 * nothing and every list is empty. Left as bare tables that is a dead end for the one
 * person who has to fix it, so this screen explains the order of operations instead.
 *
 * **Only the sections step is genuinely blocked.** Classes are not year-scoped — Class 6
 * is the same rung every year — so a school can add its classes before its first session
 * exists. The steps are numbered for guidance, and only step three refuses to start
 * early, because a section cannot exist without a year to belong to.
 */

type Step = {
  title: string;
  why: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  done: boolean;
  /** Blocked steps say what to do first rather than linking somewhere useless. */
  blockedBy?: string;
};

function ToSetup() {
  const router = useRouter();
  useEffect(() => router.replace("/setup"), [router]);
  return <Skeleton className="h-24 w-full" />;
}

export default function HomePage() {
  const {
    me,
    membership,
    activeSession,
    currentSession,
    sessionsLoading,
    needsBranchChoice,
    has,
  } = useActiveContext();

  const classes = useClasses();
  const sections = useSections();

  const classCount = classes.data?.length ?? 0;
  const sectionCount = sections.data?.length ?? 0;

  const greeting = copy.misc.hello(me.user.name.split(" ")[0] ?? me.user.name);

  /**
   * A branch has to be chosen before any of this means anything: sessions, classes and
   * sections all belong to one. Only reachable for a trust admin with several.
   */
  if (needsBranchChoice) {
    return (
      <>
        <PageHeader title={greeting} description={membership.organization.name} />
        <EmptyState
          icon={Building2Icon}
          title={copy.access.chooseBranchTitle}
          description={copy.access.chooseBranchBody}
        />
      </>
    );
  }

  /**
   * `isLoading`, not `isPending`.
   *
   * A disabled query — and the sections query is disabled until a session exists — sits
   * at `status: "pending"` indefinitely, because it has never been allowed to run. Gating
   * on `isPending` therefore left this screen showing skeletons forever in exactly the
   * situation it exists for: a branch with no session yet. `isLoading` is
   * `isPending && isFetching`, so it is false for a query that is not going to run.
   */
  const loading = sessionsLoading || classes.isLoading || sections.isLoading;

  // With a session running the day can start loading; what is missing, if anything, shows once it is known.
  if (loading && currentSession) return <Home />;

  if (loading) {
    return (
      <>
        <PageHeader title={greeting} description={membership.organization.name} />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </>
    );
  }

  const steps: Step[] = [
    {
      title: copy.setup.sessionStep,
      why: copy.setup.sessionStepWhy,
      href: "/sessions",
      icon: CalendarDaysIcon,
      done: Boolean(currentSession),
    },
    {
      title: copy.setup.classesStep,
      why: copy.setup.classesStepWhy,
      href: "/classes",
      icon: GraduationCapIcon,
      // Deliberately not gated on a session — classes are not year-scoped.
      done: classCount > 0,
    },
    {
      title: copy.setup.sectionsStep,
      why: copy.setup.sectionsStepWhy,
      href: "/classes",
      icon: LayersIcon,
      done: sectionCount > 0,
      blockedBy: activeSession
        ? classCount === 0
          ? copy.setup.classesStep
          : undefined
        : copy.setup.needsSession,
    },
  ];

  const setupComplete = steps.every((step) => step.done);

  // Whoever can set the school up goes to the setup hub, which does this job properly (ADR-087).
  if (!setupComplete && has("academic_year:create")) return <ToSetup />;

  if (!setupComplete) {
    return (
      <>
        <PageHeader title={copy.setup.title} description={copy.setup.subtitle} />
        <ol className="flex flex-col gap-3">
          {steps.map((step, index) => (
            <li key={step.title}>
              <SetupStep step={step} number={index + 1} />
            </li>
          ))}
        </ol>
      </>
    );
  }

  return <Home />;
}

/**
 * One step. Done steps stay visible rather than disappearing — seeing what is already
 * finished is what makes the list feel like progress instead of a list of complaints.
 */
function SetupStep({ step, number }: { step: Step; number: number }) {
  const blocked = Boolean(step.blockedBy) && !step.done;

  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-medium",
          step.done ? "bg-primary text-primary-foreground border-transparent" : null,
        )}
      >
        {step.done ? <CheckIcon className="size-4" /> : number}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium">{step.title}</span>
        <span className="text-muted-foreground text-sm">
          {blocked ? step.blockedBy : step.why}
        </span>
      </span>
      {step.done ? (
        <Badge variant="secondary" className="ml-auto shrink-0">
          {copy.setup.done}
        </Badge>
      ) : blocked ? null : (
        <ArrowRightIcon className="text-muted-foreground ml-auto size-4 shrink-0" />
      )}
    </>
  );

  /**
   * A blocked step is not a link. Sending someone to a screen that cannot help them
   * yet is worse than telling them what has to happen first.
   */
  if (blocked) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-dashed p-4 opacity-70">
        {body}
      </div>
    );
  }

  return (
    <Link
      href={step.href}
      className="hover:bg-muted/40 flex items-start gap-3 rounded-lg border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {body}
    </Link>
  );
}
