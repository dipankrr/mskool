CREATE TYPE "public"."pay_day_basis" AS ENUM('month', 'fixed_30', 'fixed_26');--> statement-breakpoint
CREATE TYPE "public"."payroll_line_kind" AS ENUM('one_time', 'arrears', 'correction');--> statement-breakpoint
CREATE TYPE "public"."payroll_way" AS ENUM('track', 'full');--> statement-breakpoint
CREATE TYPE "public"."suspended_pay" AS ENUM('full', 'half', 'none');--> statement-breakpoint
CREATE TYPE "public"."unpaid_days_from" AS ENUM('attendance', 'typed');--> statement-breakpoint
ALTER TYPE "public"."payroll_entry_kind" ADD VALUE 'month_reopened' BEFORE 'payment';--> statement-breakpoint
CREATE TABLE "payroll_answers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"month" varchar(7) NOT NULL,
	"held_reason" varchar(255),
	"typed_days" numeric(4, 1),
	"suspended_pay" "suspended_pay",
	"advance" numeric(12, 2),
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_answers_valid" CHECK ("typed_days" BETWEEN 0 AND 31 AND "advance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payroll_lines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"month" varchar(7) NOT NULL,
	"kind" "payroll_line_kind" NOT NULL,
	"for_month" varchar(7),
	"label" varchar(60) NOT NULL,
	"note" varchar(120),
	"amount" numeric(12, 2) NOT NULL,
	"created_by" text,
	"removed_at" timestamp with time zone,
	"removed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_lines_amount_set" CHECK ("amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "payroll_ways" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"from_month" varchar(7) NOT NULL,
	"way" "payroll_way" NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "payroll_months_school_month_uq";--> statement-breakpoint
DROP INDEX "salary_slips_staff_month_uq";--> statement-breakpoint
ALTER TABLE "payroll_months" ADD COLUMN "way" "payroll_way" DEFAULT 'track' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_months" ADD COLUMN "reopened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payroll_months" ADD COLUMN "reopened_by" text;--> statement-breakpoint
ALTER TABLE "payroll_months" ADD COLUMN "reopen_reason" varchar(255);--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD COLUMN "day_basis" "pay_day_basis" DEFAULT 'month' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD COLUMN "unpaid_from" "unpaid_days_from" DEFAULT 'attendance' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD COLUMN "unused_leave_type_id" uuid;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD COLUMN "count_unmarked_in" varchar(7);--> statement-breakpoint
ALTER TABLE "salary_slips" ADD COLUMN "detail" jsonb;--> statement-breakpoint
ALTER TABLE "salary_slips" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payroll_answers" ADD CONSTRAINT "payroll_answers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_answers" ADD CONSTRAINT "payroll_answers_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_answers" ADD CONSTRAINT "payroll_answers_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_answers" ADD CONSTRAINT "payroll_answers_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_removed_by_user_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ways" ADD CONSTRAINT "payroll_ways_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ways" ADD CONSTRAINT "payroll_ways_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ways" ADD CONSTRAINT "payroll_ways_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_answers_staff_month_uq" ON "payroll_answers" USING btree ("staff_id","month");--> statement-breakpoint
CREATE INDEX "payroll_answers_school_month_idx" ON "payroll_answers" USING btree ("school_id","month");--> statement-breakpoint
CREATE INDEX "payroll_answers_org_idx" ON "payroll_answers" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "payroll_lines_school_month_idx" ON "payroll_lines" USING btree ("school_id","month");--> statement-breakpoint
CREATE INDEX "payroll_lines_staff_idx" ON "payroll_lines" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "payroll_lines_org_idx" ON "payroll_lines" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_ways_school_from_uq" ON "payroll_ways" USING btree ("school_id","from_month");--> statement-breakpoint
CREATE INDEX "payroll_ways_org_idx" ON "payroll_ways" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "payroll_months" ADD CONSTRAINT "payroll_months_reopened_by_user_id_fk" FOREIGN KEY ("reopened_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_unused_leave_type_id_staff_leave_types_id_fk" FOREIGN KEY ("unused_leave_type_id") REFERENCES "public"."staff_leave_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_months_school_month_uq" ON "payroll_months" USING btree ("school_id","month") WHERE "payroll_months"."reopened_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "salary_slips_staff_month_uq" ON "salary_slips" USING btree ("staff_id","month") WHERE "salary_slips"."voided_at" IS NULL;--> statement-breakpoint
ALTER TABLE "salary_slips" ADD CONSTRAINT "salary_slips_voided_unpaid" CHECK ("voided_at" IS NULL OR "paid" = 0);