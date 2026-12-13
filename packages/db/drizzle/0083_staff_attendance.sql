CREATE TYPE "public"."staff_day_off_choice" AS ENUM('pay', 'off', 'note');--> statement-breakpoint
CREATE TYPE "public"."staff_leave_days_off" AS ENUM('none', 'inside', 'all');--> statement-breakpoint
CREATE TYPE "public"."staff_leave_half" AS ENUM('first', 'second');--> statement-breakpoint
CREATE TYPE "public"."staff_leave_type_kind" AS ENUM('normal', 'earned', 'unpaid');--> statement-breakpoint
CREATE TYPE "public"."staff_group" AS ENUM('teaching', 'office');--> statement-breakpoint
CREATE TYPE "public"."staff_mark_status" AS ENUM('present', 'late', 'absent', 'on_duty', 'worked_off');--> statement-breakpoint
CREATE TABLE "staff_attendance_history" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"date" date NOT NULL,
	"status" "staff_mark_status",
	"late_minutes" integer,
	"day_off_choice" "staff_day_off_choice",
	"marked_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_attendance_marks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"date" date NOT NULL,
	"status" "staff_mark_status",
	"late_minutes" integer,
	"day_off_choice" "staff_day_off_choice",
	"marked_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_attendance_marks_minutes" CHECK ("staff_attendance_marks"."late_minutes" is null or ("staff_attendance_marks"."late_minutes" between 1 and 600 and "staff_attendance_marks"."status" = 'late')),
	CONSTRAINT "staff_attendance_marks_choice" CHECK (("staff_attendance_marks"."status" = 'worked_off') is not true or "staff_attendance_marks"."day_off_choice" is not null)
);
--> statement-breakpoint
CREATE TABLE "staff_attendance_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"starts_on" date NOT NULL,
	"count_days_off_in_leave" boolean DEFAULT false NOT NULL,
	"day_off_choice" "staff_day_off_choice" DEFAULT 'pay' NOT NULL,
	"started_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_calendar_changes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"date" date NOT NULL,
	"group" "staff_group" NOT NULL,
	"working" boolean NOT NULL,
	"name" varchar(100),
	"set_by" text,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_group_weeks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"group" "staff_group" NOT NULL,
	"effective_from" date NOT NULL,
	"weekdays" boolean[] NOT NULL,
	"set_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_group_weeks_seven" CHECK (cardinality("staff_group_weeks"."weekdays") = 7)
);
--> statement-breakpoint
CREATE TABLE "staff_leave_balances" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"leave_year" integer NOT NULL,
	"taken_before" numeric(5, 1) DEFAULT '0' NOT NULL,
	"allowance" numeric(5, 1),
	"set_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_leave_types" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"name" varchar(40) NOT NULL,
	"kind" "staff_leave_type_kind" DEFAULT 'normal' NOT NULL,
	"days_per_year" numeric(5, 1),
	"half_days" boolean DEFAULT true NOT NULL,
	"every_day" boolean DEFAULT false NOT NULL,
	"carry_limit" numeric(5, 1) DEFAULT '0' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_leave_types_days" CHECK ("staff_leave_types"."days_per_year" is null or "staff_leave_types"."days_per_year" between 0 and 366)
);
--> statement-breakpoint
CREATE TABLE "staff_leaves" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"half" "staff_leave_half",
	"days_off" "staff_leave_days_off" DEFAULT 'none' NOT NULL,
	"note" varchar(255),
	"created_by" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_leaves_dates" CHECK ("staff_leaves"."to_date" >= "staff_leaves"."from_date"),
	CONSTRAINT "staff_leaves_half_one_day" CHECK ("staff_leaves"."half" is null or "staff_leaves"."from_date" = "staff_leaves"."to_date")
);
--> statement-breakpoint
CREATE TABLE "staff_work_profiles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"group" "staff_group",
	"weekdays" boolean[],
	"set_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_work_profiles_seven" CHECK ("staff_work_profiles"."weekdays" is null or cardinality("staff_work_profiles"."weekdays") = 7)
);
--> statement-breakpoint
ALTER TABLE "staff_attendance_history" ADD CONSTRAINT "staff_attendance_history_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_history" ADD CONSTRAINT "staff_attendance_history_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_history" ADD CONSTRAINT "staff_attendance_history_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_history" ADD CONSTRAINT "staff_attendance_history_marked_by_user_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_marks" ADD CONSTRAINT "staff_attendance_marks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_marks" ADD CONSTRAINT "staff_attendance_marks_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_marks" ADD CONSTRAINT "staff_attendance_marks_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_marks" ADD CONSTRAINT "staff_attendance_marks_marked_by_user_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_calendar_changes" ADD CONSTRAINT "staff_calendar_changes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_calendar_changes" ADD CONSTRAINT "staff_calendar_changes_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_calendar_changes" ADD CONSTRAINT "staff_calendar_changes_set_by_user_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_group_weeks" ADD CONSTRAINT "staff_group_weeks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_group_weeks" ADD CONSTRAINT "staff_group_weeks_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_group_weeks" ADD CONSTRAINT "staff_group_weeks_set_by_user_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_balances" ADD CONSTRAINT "staff_leave_balances_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_balances" ADD CONSTRAINT "staff_leave_balances_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_balances" ADD CONSTRAINT "staff_leave_balances_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_balances" ADD CONSTRAINT "staff_leave_balances_type_id_staff_leave_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."staff_leave_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_balances" ADD CONSTRAINT "staff_leave_balances_set_by_user_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_types" ADD CONSTRAINT "staff_leave_types_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_types" ADD CONSTRAINT "staff_leave_types_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_type_id_staff_leave_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."staff_leave_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_cancelled_by_user_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_work_profiles" ADD CONSTRAINT "staff_work_profiles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_work_profiles" ADD CONSTRAINT "staff_work_profiles_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_work_profiles" ADD CONSTRAINT "staff_work_profiles_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_work_profiles" ADD CONSTRAINT "staff_work_profiles_set_by_user_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_attendance_history_staff_date_idx" ON "staff_attendance_history" USING btree ("staff_id","date");--> statement-breakpoint
CREATE INDEX "staff_attendance_history_school_idx" ON "staff_attendance_history" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "staff_attendance_history_org_idx" ON "staff_attendance_history" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_attendance_marks_staff_date_uq" ON "staff_attendance_marks" USING btree ("staff_id","date");--> statement-breakpoint
CREATE INDEX "staff_attendance_marks_school_date_idx" ON "staff_attendance_marks" USING btree ("school_id","date");--> statement-breakpoint
CREATE INDEX "staff_attendance_marks_org_idx" ON "staff_attendance_marks" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_attendance_settings_school_uq" ON "staff_attendance_settings" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "staff_attendance_settings_org_idx" ON "staff_attendance_settings" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_calendar_changes_live_uq" ON "staff_calendar_changes" USING btree ("school_id","date","group") WHERE "staff_calendar_changes"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "staff_calendar_changes_org_idx" ON "staff_calendar_changes" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_group_weeks_school_group_from_uq" ON "staff_group_weeks" USING btree ("school_id","group","effective_from");--> statement-breakpoint
CREATE INDEX "staff_group_weeks_org_idx" ON "staff_group_weeks" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_leave_balances_uq" ON "staff_leave_balances" USING btree ("staff_id","type_id","leave_year");--> statement-breakpoint
CREATE INDEX "staff_leave_balances_school_idx" ON "staff_leave_balances" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "staff_leave_balances_org_idx" ON "staff_leave_balances" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_leave_types_school_name_uq" ON "staff_leave_types" USING btree ("school_id",lower("name")) WHERE "staff_leave_types"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "staff_leave_types_org_idx" ON "staff_leave_types" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "staff_leaves_staff_idx" ON "staff_leaves" USING btree ("staff_id","from_date");--> statement-breakpoint
CREATE INDEX "staff_leaves_school_idx" ON "staff_leaves" USING btree ("school_id","from_date");--> statement-breakpoint
CREATE INDEX "staff_leaves_org_idx" ON "staff_leaves" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_work_profiles_staff_from_uq" ON "staff_work_profiles" USING btree ("staff_id","effective_from");--> statement-breakpoint
CREATE INDEX "staff_work_profiles_school_idx" ON "staff_work_profiles" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "staff_work_profiles_org_idx" ON "staff_work_profiles" USING btree ("organization_id");--> statement-breakpoint
-- The history of a mark is only ever added to (ADR-089).
CREATE OR REPLACE FUNCTION staff_attendance_history_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'staff_attendance_history is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER staff_attendance_history_append_only_trg
BEFORE UPDATE OR DELETE ON "staff_attendance_history"
FOR EACH ROW EXECUTE FUNCTION staff_attendance_history_append_only();
--> statement-breakpoint
-- Existing organisations get the same defaults a new one does. The org admin
-- can change who has it in Roles & access.
INSERT INTO "org_role_permissions" ("organization_id", "role_type", "permission")
SELECT o."id", r."role_type"::role_type, p."permission"
FROM "organizations" o
CROSS JOIN (VALUES ('org_admin'), ('principal'), ('vice_principal'), ('staff_coordinator')) AS r("role_type")
CROSS JOIN (VALUES ('staff_attendance:read'), ('staff_attendance:mark'), ('staff_attendance:manage')) AS p("permission")
ON CONFLICT ("organization_id", "role_type", "permission") DO NOTHING;
