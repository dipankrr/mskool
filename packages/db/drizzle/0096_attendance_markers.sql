CREATE TYPE "public"."attendance_marker_status" AS ENUM('active', 'requested', 'declined');--> statement-breakpoint
CREATE TYPE "public"."attendance_who_marks" AS ENUM('section_teachers', 'timetable', 'any_teacher', 'chosen');--> statement-breakpoint
CREATE TABLE "attendance_markers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"from_date" date,
	"to_date" date,
	"status" "attendance_marker_status" DEFAULT 'active' NOT NULL,
	"note" varchar(200),
	"created_by" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_markers_dates" CHECK (("attendance_markers"."from_date" IS NULL AND "attendance_markers"."to_date" IS NULL AND "attendance_markers"."status" = 'active') OR ("attendance_markers"."from_date" IS NOT NULL AND "attendance_markers"."to_date" IS NOT NULL AND "attendance_markers"."to_date" >= "attendance_markers"."from_date"))
);
--> statement-breakpoint
ALTER TABLE "attendance_policies" ADD COLUMN "who_marks" "attendance_who_marks" DEFAULT 'section_teachers' NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_markers" ADD CONSTRAINT "attendance_markers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_markers" ADD CONSTRAINT "attendance_markers_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_markers" ADD CONSTRAINT "attendance_markers_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_markers" ADD CONSTRAINT "attendance_markers_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_markers" ADD CONSTRAINT "attendance_markers_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_markers" ADD CONSTRAINT "attendance_markers_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_markers" ADD CONSTRAINT "attendance_markers_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_markers_standing_uq" ON "attendance_markers" USING btree ("section_id","staff_id") WHERE "attendance_markers"."from_date" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_markers_request_uq" ON "attendance_markers" USING btree ("section_id","staff_id") WHERE "attendance_markers"."status" = 'requested';--> statement-breakpoint
CREATE INDEX "attendance_markers_section_idx" ON "attendance_markers" USING btree ("section_id","staff_id");--> statement-breakpoint
CREATE INDEX "attendance_markers_staff_idx" ON "attendance_markers" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "attendance_markers_school_idx" ON "attendance_markers" USING btree ("school_id","status");--> statement-breakpoint
-- The office marks a section when its teacher can't (ADR-105). Existing
-- organisations get the same defaults a new one does.
INSERT INTO "org_role_permissions" ("organization_id", "role_type", "permission")
SELECT o."id", r."role_type"::role_type, 'attendance:create'
FROM "organizations" o
CROSS JOIN (VALUES ('principal'), ('vice_principal')) AS r("role_type")
ON CONFLICT ("organization_id", "role_type", "permission") DO NOTHING;
