CREATE TYPE "public"."timetable_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TABLE "timetable_lessons" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"timetable_id" uuid NOT NULL,
	"section_id" uuid,
	"group_id" uuid,
	"weekday" smallint NOT NULL,
	"period" smallint NOT NULL,
	"subject_id" uuid,
	"label" varchar(40),
	"staff_id" uuid,
	"staff2_id" uuid,
	"joint_id" uuid,
	CONSTRAINT "timetable_lessons_one_owner" CHECK (("timetable_lessons"."section_id" IS NULL) <> ("timetable_lessons"."group_id" IS NULL)),
	CONSTRAINT "timetable_lessons_subject_or_label" CHECK (("timetable_lessons"."subject_id" IS NULL) <> ("timetable_lessons"."label" IS NULL)),
	CONSTRAINT "timetable_lessons_cell" CHECK ("timetable_lessons"."weekday" BETWEEN 0 AND 6 AND "timetable_lessons"."period" BETWEEN 0 AND 23)
);
--> statement-breakpoint
CREATE TABLE "timetables" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"status" timetable_status NOT NULL,
	"setup" jsonb NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"published_revision" integer,
	"last_save_id" uuid,
	"effective_from" date,
	"published_at" timestamp with time zone,
	"published_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timetables_published_has_date" CHECK (("timetables"."status" = 'published') = ("timetables"."effective_from" IS NOT NULL AND "timetables"."published_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "timetable_lessons" ADD CONSTRAINT "timetable_lessons_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_lessons" ADD CONSTRAINT "timetable_lessons_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_lessons" ADD CONSTRAINT "timetable_lessons_timetable_id_timetables_id_fk" FOREIGN KEY ("timetable_id") REFERENCES "public"."timetables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_lessons" ADD CONSTRAINT "timetable_lessons_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_lessons" ADD CONSTRAINT "timetable_lessons_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_lessons" ADD CONSTRAINT "timetable_lessons_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_lessons" ADD CONSTRAINT "timetable_lessons_staff2_id_staff_id_fk" FOREIGN KEY ("staff2_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetables" ADD CONSTRAINT "timetables_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetables" ADD CONSTRAINT "timetables_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetables" ADD CONSTRAINT "timetables_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetables" ADD CONSTRAINT "timetables_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "timetable_lessons_section_cell_uq" ON "timetable_lessons" USING btree ("timetable_id","section_id","weekday","period") WHERE "timetable_lessons"."section_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "timetable_lessons_group_cell_uq" ON "timetable_lessons" USING btree ("timetable_id","group_id","weekday","period") WHERE "timetable_lessons"."group_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "timetable_lessons_staff_idx" ON "timetable_lessons" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "timetable_lessons_staff2_idx" ON "timetable_lessons" USING btree ("staff2_id");--> statement-breakpoint
CREATE INDEX "timetable_lessons_section_idx" ON "timetable_lessons" USING btree ("section_id");--> statement-breakpoint
CREATE INDEX "timetable_lessons_school_idx" ON "timetable_lessons" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "timetable_lessons_org_idx" ON "timetable_lessons" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "timetables_one_draft_uq" ON "timetables" USING btree ("school_id","academic_year_id") WHERE "timetables"."status" = 'draft';--> statement-breakpoint
CREATE INDEX "timetables_running_idx" ON "timetables" USING btree ("school_id","academic_year_id","effective_from") WHERE "timetables"."status" = 'published';--> statement-breakpoint
CREATE INDEX "timetables_org_idx" ON "timetables" USING btree ("organization_id");