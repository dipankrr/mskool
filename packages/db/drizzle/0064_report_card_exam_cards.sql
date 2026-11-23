DROP INDEX "published_report_cards_annual_version_uq";--> statement-breakpoint
DROP INDEX "published_report_cards_annual_current_uq";--> statement-breakpoint
ALTER TABLE "published_report_cards" ADD COLUMN "exam_id" uuid;--> statement-breakpoint
ALTER TABLE "published_report_cards" ADD CONSTRAINT "published_report_cards_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "published_report_cards_exam_version_uq" ON "published_report_cards" USING btree ("student_id","exam_id","version") WHERE exam_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "published_report_cards_exam_current_uq" ON "published_report_cards" USING btree ("student_id","exam_id") WHERE is_current = true AND exam_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "published_report_cards_annual_version_uq" ON "published_report_cards" USING btree ("student_id","academic_year_id","version") WHERE term_id IS NULL AND exam_id IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "published_report_cards_annual_current_uq" ON "published_report_cards" USING btree ("student_id","academic_year_id") WHERE is_current = true AND term_id IS NULL AND exam_id IS NULL;--> statement-breakpoint
ALTER TABLE "published_report_cards" ADD CONSTRAINT "published_report_cards_one_key" CHECK (term_id IS NULL OR exam_id IS NULL);