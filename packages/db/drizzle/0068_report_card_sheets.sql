-- ADR-080: no real cards exist yet and there is no backward compatibility; every
-- old card (v1 and v2) goes, so the new not-null class_id needs no backfill.
DELETE FROM "published_report_cards";--> statement-breakpoint
CREATE TABLE "published_result_sheets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"result_kind" "result_kind" NOT NULL,
	"exam_id" uuid,
	"term_id" uuid,
	"version" integer NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"replaces_version" integer,
	"sheet_data" jsonb NOT NULL,
	"digest" varchar(64) NOT NULL,
	"revision_reason" varchar(500),
	"published_by" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "published_result_sheets_key" CHECK ((result_kind = 'exam' AND exam_id IS NOT NULL AND term_id IS NULL) OR (result_kind = 'term' AND term_id IS NOT NULL AND exam_id IS NULL) OR (result_kind = 'final' AND exam_id IS NULL AND term_id IS NULL))
);
--> statement-breakpoint
ALTER TABLE "published_report_cards" ADD COLUMN "class_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "published_report_cards" ADD COLUMN "section_id" uuid;--> statement-breakpoint
ALTER TABLE "report_card_templates" ADD COLUMN "result_kinds" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "published_result_sheets" ADD CONSTRAINT "published_result_sheets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_result_sheets" ADD CONSTRAINT "published_result_sheets_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_result_sheets" ADD CONSTRAINT "published_result_sheets_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_result_sheets" ADD CONSTRAINT "published_result_sheets_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_result_sheets" ADD CONSTRAINT "published_result_sheets_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_result_sheets" ADD CONSTRAINT "published_result_sheets_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_result_sheets" ADD CONSTRAINT "published_result_sheets_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "published_result_sheets_version_uq" ON "published_result_sheets" USING btree ("class_id","academic_year_id","result_kind",coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid),"version");--> statement-breakpoint
CREATE UNIQUE INDEX "published_result_sheets_current_uq" ON "published_result_sheets" USING btree ("class_id","academic_year_id","result_kind",coalesce(exam_id, term_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE is_current = true;--> statement-breakpoint
CREATE INDEX "published_result_sheets_school_idx" ON "published_result_sheets" USING btree ("school_id","academic_year_id");--> statement-breakpoint
CREATE INDEX "published_result_sheets_org_idx" ON "published_result_sheets" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "published_report_cards" ADD CONSTRAINT "published_report_cards_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_report_cards" ADD CONSTRAINT "published_report_cards_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "published_report_cards_class_idx" ON "published_report_cards" USING btree ("class_id","academic_year_id");