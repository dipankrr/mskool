CREATE TYPE "public"."combine_method" AS ENUM('average', 'add_up');--> statement-breakpoint
CREATE TYPE "public"."exam_lock_action" AS ENUM('lock', 'unlock');--> statement-breakpoint
CREATE TYPE "public"."rank_by" AS ENUM('percent', 'total', 'grade_point');--> statement-breakpoint
CREATE TYPE "public"."rank_ties" AS ENUM('competition', 'dense');--> statement-breakpoint
CREATE TYPE "public"."result_choice" AS ENUM('weighted', 'average', 'add_up', 'one_only', 'best_n', 'custom');--> statement-breakpoint
CREATE TYPE "public"."result_display" AS ENUM('full_marks', 'percent');--> statement-breakpoint
CREATE TYPE "public"."result_kind" AS ENUM('exam', 'term', 'final');--> statement-breakpoint
CREATE TYPE "public"."result_method" AS ENUM('weighted', 'add_up');--> statement-breakpoint
CREATE TYPE "public"."subject_choice_action" AS ENUM('set', 'cleared');--> statement-breakpoint
CREATE TYPE "public"."when_failed" AS ENUM('not_promoted', 'compartment', 're_exam', 'promote_anyway');--> statement-breakpoint
CREATE TABLE "subject_parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"mapping_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"sequence" smallint DEFAULT 0 NOT NULL,
	"default_max_marks" numeric(6, 2),
	"default_pass_percent" numeric(5, 2) DEFAULT '33.00' NOT NULL,
	"must_pass_on_own" boolean DEFAULT false NOT NULL,
	"grading_scale_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subject_parts_pass_range" CHECK (default_pass_percent >= 0 AND default_pass_percent <= 100)
);
--> statement-breakpoint
CREATE TABLE "class_result_defaults" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"class_id" uuid,
	"pass_rule_id" uuid,
	"grading_scale_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "class_subject_result_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"mapping_id" uuid NOT NULL,
	"combine_method" "combine_method",
	"combined_into_mapping_id" uuid,
	"grading_scale_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_subject_result_settings_not_both" CHECK (combine_method IS NULL OR combined_into_mapping_id IS NULL),
	CONSTRAINT "class_subject_result_settings_not_self" CHECK (combined_into_mapping_id IS NULL OR combined_into_mapping_id <> mapping_id)
);
--> statement-breakpoint
CREATE TABLE "exam_lock_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"action" "exam_lock_action" NOT NULL,
	"reason" varchar(500),
	"acted_by" text,
	"acted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_lock_events_unlock_reason" CHECK (action = 'lock' OR reason IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "pass_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"subject_pass_percent" numeric(5, 2),
	"min_subjects" smallint,
	"must_pass_subject_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"failing_grades" varchar(10)[] DEFAULT '{}'::varchar[] NOT NULL,
	"overall_percent_min" numeric(5, 2),
	"grace_allowed" boolean DEFAULT false NOT NULL,
	"grace_per_subject" numeric(5, 2),
	"grace_total" numeric(5, 2),
	"absent_fails_paper" boolean DEFAULT true NOT NULL,
	"exempt_leaves_full_marks" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pass_rules_grace_caps_present" CHECK (NOT grace_allowed OR (grace_per_subject IS NOT NULL AND grace_total IS NOT NULL)),
	CONSTRAINT "pass_rules_percent_ranges" CHECK ((subject_pass_percent IS NULL OR subject_pass_percent BETWEEN 0 AND 100) AND (overall_percent_min IS NULL OR overall_percent_min BETWEEN 0 AND 100))
);
--> statement-breakpoint
CREATE TABLE "result_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"result_kind" "result_kind" NOT NULL,
	"exam_id" uuid,
	"term_id" uuid,
	"subject_id" uuid NOT NULL,
	"marks" numeric(6, 2) NOT NULL,
	"reason" varchar(500) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "result_adjustments_key" CHECK ((result_kind = 'exam' AND exam_id IS NOT NULL AND term_id IS NULL) OR (result_kind = 'term' AND term_id IS NOT NULL AND exam_id IS NULL) OR (result_kind = 'final' AND exam_id IS NULL AND term_id IS NULL))
);
--> statement-breakpoint
CREATE TABLE "result_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"result_kind" "result_kind" NOT NULL,
	"exam_id" uuid,
	"term_id" uuid,
	"reason" varchar(500) NOT NULL,
	"held_by" text,
	"held_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_by" text,
	"released_at" timestamp with time zone,
	CONSTRAINT "result_holds_key" CHECK ((result_kind = 'exam' AND exam_id IS NOT NULL AND term_id IS NULL) OR (result_kind = 'term' AND term_id IS NOT NULL AND exam_id IS NULL) OR (result_kind = 'final' AND exam_id IS NULL AND term_id IS NULL))
);
--> statement-breakpoint
CREATE TABLE "result_remarks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"result_kind" "result_kind" NOT NULL,
	"exam_id" uuid,
	"term_id" uuid,
	"remark" varchar(1000) NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "result_remarks_key" CHECK ((result_kind = 'exam' AND exam_id IS NOT NULL AND term_id IS NULL) OR (result_kind = 'term' AND term_id IS NOT NULL AND exam_id IS NULL) OR (result_kind = 'final' AND exam_id IS NULL AND term_id IS NULL))
);
--> statement-breakpoint
CREATE TABLE "result_setup_line_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"line_id" uuid NOT NULL,
	"sequence" smallint NOT NULL,
	"exam_id" uuid,
	"term_id" uuid,
	CONSTRAINT "result_setup_line_sources_one" CHECK ((exam_id IS NULL) <> (term_id IS NULL))
);
--> statement-breakpoint
CREATE TABLE "result_setup_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"setup_id" uuid NOT NULL,
	"sequence" smallint NOT NULL,
	"weight" numeric(5, 2),
	"best" smallint,
	"part_names" varchar(100)[],
	"must_pass" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "result_setup_lines_best_positive" CHECK (best IS NULL OR best >= 1)
);
--> statement-breakpoint
CREATE TABLE "result_setups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"class_id" uuid,
	"kind" "result_kind" NOT NULL,
	"term_id" uuid,
	"exam_id" uuid,
	"choice" "result_choice" NOT NULL,
	"method" "result_method" NOT NULL,
	"display" "result_display" DEFAULT 'full_marks' NOT NULL,
	"rank_by" "rank_by" DEFAULT 'percent' NOT NULL,
	"rank_ties" "rank_ties" DEFAULT 'competition' NOT NULL,
	"show_rank" boolean DEFAULT true NOT NULL,
	"pass_rule_id" uuid,
	"no_pass_fail" boolean DEFAULT false NOT NULL,
	"when_failed" "when_failed",
	"compartment_max_subjects" smallint,
	"min_attendance_percent" numeric(5, 2),
	"confirmed_at" timestamp with time zone,
	"confirmed_by" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "result_setups_kind_keys" CHECK ((kind = 'term' AND term_id IS NOT NULL AND exam_id IS NULL) OR (kind = 'final' AND term_id IS NULL AND exam_id IS NULL) OR (kind = 'exam' AND exam_id IS NOT NULL AND term_id IS NULL)),
	CONSTRAINT "result_setups_final_only" CHECK (kind = 'final' OR (when_failed IS NULL AND compartment_max_subjects IS NULL AND min_attendance_percent IS NULL)),
	CONSTRAINT "result_setups_compartment_max" CHECK (when_failed IS DISTINCT FROM 'compartment' OR compartment_max_subjects IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "student_subject_exception_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"mapping_id" uuid NOT NULL,
	"action" "subject_choice_action" NOT NULL,
	"takes" boolean NOT NULL,
	"changed_by" text,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_subject_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"mapping_id" uuid NOT NULL,
	"takes" boolean NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_components" ADD COLUMN "part_id" uuid;--> statement-breakpoint
ALTER TABLE "exam_components" ADD COLUMN "part_date" date;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "carries_term_grades" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "student_component_results" ADD COLUMN "is_medical" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "student_component_results" ADD COLUMN "remark" varchar(500);--> statement-breakpoint
ALTER TABLE "subject_parts" ADD CONSTRAINT "subject_parts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subject_parts" ADD CONSTRAINT "subject_parts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subject_parts" ADD CONSTRAINT "subject_parts_mapping_id_class_subject_mappings_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."class_subject_mappings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subject_parts" ADD CONSTRAINT "subject_parts_grading_scale_id_grading_scales_id_fk" FOREIGN KEY ("grading_scale_id") REFERENCES "public"."grading_scales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subject_parts" ADD CONSTRAINT "subject_parts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_result_defaults" ADD CONSTRAINT "class_result_defaults_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_result_defaults" ADD CONSTRAINT "class_result_defaults_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_result_defaults" ADD CONSTRAINT "class_result_defaults_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_result_defaults" ADD CONSTRAINT "class_result_defaults_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_result_defaults" ADD CONSTRAINT "class_result_defaults_pass_rule_id_pass_rules_id_fk" FOREIGN KEY ("pass_rule_id") REFERENCES "public"."pass_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_result_defaults" ADD CONSTRAINT "class_result_defaults_grading_scale_id_grading_scales_id_fk" FOREIGN KEY ("grading_scale_id") REFERENCES "public"."grading_scales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_result_defaults" ADD CONSTRAINT "class_result_defaults_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_subject_result_settings" ADD CONSTRAINT "class_subject_result_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_subject_result_settings" ADD CONSTRAINT "class_subject_result_settings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_subject_result_settings" ADD CONSTRAINT "class_subject_result_settings_mapping_id_class_subject_mappings_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."class_subject_mappings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_subject_result_settings" ADD CONSTRAINT "class_subject_result_settings_combined_into_mapping_id_class_subject_mappings_id_fk" FOREIGN KEY ("combined_into_mapping_id") REFERENCES "public"."class_subject_mappings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_subject_result_settings" ADD CONSTRAINT "class_subject_result_settings_grading_scale_id_grading_scales_id_fk" FOREIGN KEY ("grading_scale_id") REFERENCES "public"."grading_scales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_subject_result_settings" ADD CONSTRAINT "class_subject_result_settings_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_lock_events" ADD CONSTRAINT "exam_lock_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_lock_events" ADD CONSTRAINT "exam_lock_events_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_lock_events" ADD CONSTRAINT "exam_lock_events_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_lock_events" ADD CONSTRAINT "exam_lock_events_acted_by_user_id_fk" FOREIGN KEY ("acted_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pass_rules" ADD CONSTRAINT "pass_rules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pass_rules" ADD CONSTRAINT "pass_rules_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pass_rules" ADD CONSTRAINT "pass_rules_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_adjustments" ADD CONSTRAINT "result_adjustments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_adjustments" ADD CONSTRAINT "result_adjustments_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_adjustments" ADD CONSTRAINT "result_adjustments_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_adjustments" ADD CONSTRAINT "result_adjustments_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_adjustments" ADD CONSTRAINT "result_adjustments_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_adjustments" ADD CONSTRAINT "result_adjustments_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_adjustments" ADD CONSTRAINT "result_adjustments_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_adjustments" ADD CONSTRAINT "result_adjustments_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_holds" ADD CONSTRAINT "result_holds_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_holds" ADD CONSTRAINT "result_holds_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_holds" ADD CONSTRAINT "result_holds_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_holds" ADD CONSTRAINT "result_holds_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_holds" ADD CONSTRAINT "result_holds_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_holds" ADD CONSTRAINT "result_holds_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_holds" ADD CONSTRAINT "result_holds_held_by_user_id_fk" FOREIGN KEY ("held_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_holds" ADD CONSTRAINT "result_holds_released_by_user_id_fk" FOREIGN KEY ("released_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_remarks" ADD CONSTRAINT "result_remarks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_remarks" ADD CONSTRAINT "result_remarks_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_remarks" ADD CONSTRAINT "result_remarks_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_remarks" ADD CONSTRAINT "result_remarks_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_remarks" ADD CONSTRAINT "result_remarks_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_remarks" ADD CONSTRAINT "result_remarks_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_remarks" ADD CONSTRAINT "result_remarks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setup_line_sources" ADD CONSTRAINT "result_setup_line_sources_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setup_line_sources" ADD CONSTRAINT "result_setup_line_sources_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setup_line_sources" ADD CONSTRAINT "result_setup_line_sources_line_id_result_setup_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."result_setup_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setup_line_sources" ADD CONSTRAINT "result_setup_line_sources_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setup_line_sources" ADD CONSTRAINT "result_setup_line_sources_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setup_lines" ADD CONSTRAINT "result_setup_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setup_lines" ADD CONSTRAINT "result_setup_lines_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setup_lines" ADD CONSTRAINT "result_setup_lines_setup_id_result_setups_id_fk" FOREIGN KEY ("setup_id") REFERENCES "public"."result_setups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_pass_rule_id_pass_rules_id_fk" FOREIGN KEY ("pass_rule_id") REFERENCES "public"."pass_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_confirmed_by_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_setups" ADD CONSTRAINT "result_setups_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exception_events" ADD CONSTRAINT "student_subject_exception_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exception_events" ADD CONSTRAINT "student_subject_exception_events_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exception_events" ADD CONSTRAINT "student_subject_exception_events_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exception_events" ADD CONSTRAINT "student_subject_exception_events_mapping_id_class_subject_mappings_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."class_subject_mappings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exception_events" ADD CONSTRAINT "student_subject_exception_events_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exceptions" ADD CONSTRAINT "student_subject_exceptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exceptions" ADD CONSTRAINT "student_subject_exceptions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exceptions" ADD CONSTRAINT "student_subject_exceptions_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exceptions" ADD CONSTRAINT "student_subject_exceptions_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exceptions" ADD CONSTRAINT "student_subject_exceptions_mapping_id_class_subject_mappings_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."class_subject_mappings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_subject_exceptions" ADD CONSTRAINT "student_subject_exceptions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subject_parts_mapping_name_uq" ON "subject_parts" USING btree ("mapping_id","name") WHERE is_active = true;--> statement-breakpoint
CREATE INDEX "subject_parts_mapping_idx" ON "subject_parts" USING btree ("mapping_id");--> statement-breakpoint
CREATE INDEX "subject_parts_org_idx" ON "subject_parts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "class_result_defaults_school_uq" ON "class_result_defaults" USING btree ("school_id","academic_year_id") WHERE class_id IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "class_result_defaults_class_uq" ON "class_result_defaults" USING btree ("school_id","academic_year_id","class_id") WHERE class_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "class_result_defaults_org_idx" ON "class_result_defaults" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "class_subject_result_settings_mapping_uq" ON "class_subject_result_settings" USING btree ("mapping_id");--> statement-breakpoint
CREATE INDEX "class_subject_result_settings_into_idx" ON "class_subject_result_settings" USING btree ("combined_into_mapping_id");--> statement-breakpoint
CREATE INDEX "class_subject_result_settings_org_idx" ON "class_subject_result_settings" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "exam_lock_events_exam_idx" ON "exam_lock_events" USING btree ("exam_id","acted_at");--> statement-breakpoint
CREATE INDEX "exam_lock_events_org_idx" ON "exam_lock_events" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pass_rules_school_name_uq" ON "pass_rules" USING btree ("school_id","name") WHERE is_active = true;--> statement-breakpoint
CREATE INDEX "pass_rules_school_idx" ON "pass_rules" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "pass_rules_org_idx" ON "pass_rules" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "result_adjustments_live_uq" ON "result_adjustments" USING btree ("student_id","academic_year_id","result_kind","subject_id",coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE is_active = true;--> statement-breakpoint
CREATE INDEX "result_adjustments_org_idx" ON "result_adjustments" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "result_holds_live_uq" ON "result_holds" USING btree ("student_id","academic_year_id","result_kind",coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE released_at IS NULL;--> statement-breakpoint
CREATE INDEX "result_holds_org_idx" ON "result_holds" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "result_remarks_student_result_uq" ON "result_remarks" USING btree ("student_id","academic_year_id","result_kind",coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE INDEX "result_remarks_org_idx" ON "result_remarks" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "result_setup_line_sources_line_seq_uq" ON "result_setup_line_sources" USING btree ("line_id","sequence");--> statement-breakpoint
CREATE INDEX "result_setup_line_sources_org_idx" ON "result_setup_line_sources" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "result_setup_lines_setup_seq_uq" ON "result_setup_lines" USING btree ("setup_id","sequence");--> statement-breakpoint
CREATE INDEX "result_setup_lines_org_idx" ON "result_setup_lines" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "result_setups_year_idx" ON "result_setups" USING btree ("school_id","academic_year_id");--> statement-breakpoint
CREATE INDEX "result_setups_org_idx" ON "result_setups" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "result_setups_term_school_uq" ON "result_setups" USING btree ("school_id","term_id") WHERE kind = 'term' AND class_id IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "result_setups_term_class_uq" ON "result_setups" USING btree ("school_id","term_id","class_id") WHERE kind = 'term' AND class_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "result_setups_final_school_uq" ON "result_setups" USING btree ("school_id","academic_year_id") WHERE kind = 'final' AND class_id IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "result_setups_final_class_uq" ON "result_setups" USING btree ("school_id","academic_year_id","class_id") WHERE kind = 'final' AND class_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "result_setups_exam_school_uq" ON "result_setups" USING btree ("school_id","exam_id") WHERE kind = 'exam' AND class_id IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "result_setups_exam_class_uq" ON "result_setups" USING btree ("school_id","exam_id","class_id") WHERE kind = 'exam' AND class_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "student_subject_exception_events_student_idx" ON "student_subject_exception_events" USING btree ("student_id","changed_at");--> statement-breakpoint
CREATE INDEX "student_subject_exception_events_org_idx" ON "student_subject_exception_events" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "student_subject_exceptions_live_uq" ON "student_subject_exceptions" USING btree ("student_id","mapping_id") WHERE is_active = true;--> statement-breakpoint
CREATE INDEX "student_subject_exceptions_year_idx" ON "student_subject_exceptions" USING btree ("academic_year_id");--> statement-breakpoint
CREATE INDEX "student_subject_exceptions_mapping_idx" ON "student_subject_exceptions" USING btree ("mapping_id");--> statement-breakpoint
CREATE INDEX "student_subject_exceptions_org_idx" ON "student_subject_exceptions" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "exam_components" ADD CONSTRAINT "exam_components_part_id_subject_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."subject_parts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_components_part_idx" ON "exam_components" USING btree ("part_id");--> statement-breakpoint
ALTER TABLE "student_component_results" ADD CONSTRAINT "student_component_results_medical_is_absent" CHECK (NOT is_medical OR is_absent);