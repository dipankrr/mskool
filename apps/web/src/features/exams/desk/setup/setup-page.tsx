"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useExamBase } from "../data";
import { LinkTabs, NoAccess, NoSession, PageHead } from "../ui";
import { ScalesSection, TypesSection } from "./catalog";
import { setupCopy as c } from "./copy";
import { MadeSection } from "./made";
import { PartsSection } from "./parts";
import { RulesSection } from "./rules";
import { TakesSection } from "./takes";

const TABS = ["made", "rules", "scales", "types", "parts", "takes"] as const;
type Tab = (typeof TABS)[number];

/**
 * EXAM SETUP — everything a school sets once a year so results come out
 * right: how terms and the final are made, pass rules, grading scales,
 * subject types, each class subject's parts, and who takes which subject.
 */
export function ExamSetupPage() {
  const params = useSearchParams();
  const { has, session } = useExamBase();
  const [classId, setClassId] = useState<string | null>(null);
  const asked = params.get("tab") as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) ? asked : "made";

  if (!has("exam:read")) return <NoAccess />;
  if (!session) return <NoSession />;

  return (
    <div className="pb-16">
      <PageHead title={c.title} sub={c.sub} />
      <LinkTabs className="mb-5" value={tab} tabs={TABS.map((t) => ({ value: t, label: c.tabs[t], href: `/exams/setup?tab=${t}` }))} />
      {tab === "made" ? <MadeSection /> : null}
      {tab === "rules" ? <RulesSection /> : null}
      {tab === "scales" ? <ScalesSection /> : null}
      {tab === "types" ? <TypesSection /> : null}
      {tab === "parts" ? <PartsSection classId={classId} setClassId={setClassId} /> : null}
      {tab === "takes" ? <TakesSection classId={classId} setClassId={setClassId} /> : null}
    </div>
  );
}
