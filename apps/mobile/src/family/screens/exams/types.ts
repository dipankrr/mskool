import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import type { ExamEntry } from "../../lib/exams";

type Outputs = inferRouterOutputs<AppRouter>["portalExam"];

export type Exam = Outputs["schedule"]["list"][number];
export type Paper = Outputs["schedule"]["detail"]["papers"][number];
export type Results = Outputs["results"]["session"];
export type Result = Results["results"][number];
export type Published = Extract<Result, { state: "published" }>;
export type Subject = Published["subjects"][number];
export type Entry = ExamEntry<Exam, Result>;
export type Tab = "results" | "dates";
export type Download = "report" | "admit";

/** What the two printed cards say about the child and the school. */
export type Child = {
  name: string;
  photo: string | null;
  className: string;
  rollNumber: string | null;
  admissionNumber: string | null;
  schoolName: string;
  schoolLogo: string | null;
  session: string;
};
