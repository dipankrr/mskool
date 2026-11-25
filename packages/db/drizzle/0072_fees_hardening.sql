CREATE TYPE "public"."fee_due_cancel_reason" AS ENUM('staff', 'left', 'paused', 'record_cancelled', 'service_stopped', 'not_new');--> statement-breakpoint
ALTER TABLE "opening_balances" DROP CONSTRAINT "opening_balances_student_year_origin_uq";--> statement-breakpoint
ALTER TABLE "academic_years" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "academic_years" ADD COLUMN "closed_by" text;--> statement-breakpoint
ALTER TABLE "academic_years" ADD COLUMN "reopened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "academic_years" ADD COLUMN "reopened_by" text;--> statement-breakpoint
ALTER TABLE "academic_years" ADD COLUMN "reopen_reason" varchar(255);--> statement-breakpoint
ALTER TABLE "student_enrollments" ADD COLUMN "is_new_admission" boolean;--> statement-breakpoint
ALTER TABLE "fee_installments" ADD COLUMN "cancel_reason" "fee_due_cancel_reason";--> statement-breakpoint
ALTER TABLE "fee_installments" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fee_refunds" ADD COLUMN "reopens_dues" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "opening_balances" ADD COLUMN "source_payment_id" uuid;--> statement-breakpoint
ALTER TABLE "student_fee_assignments" ADD COLUMN "pauses" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_closed_by_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_reopened_by_user_id_fk" FOREIGN KEY ("reopened_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_source_payment_id_fee_payments_id_fk" FOREIGN KEY ("source_payment_id") REFERENCES "public"."fee_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_student_year_origin_uq" UNIQUE NULLS NOT DISTINCT("student_id","academic_year_id","origin_academic_year_id","source_payment_id");--> statement-breakpoint
-- Dues cancelled before reasons existed: nothing automatic may reopen them.
UPDATE "fee_installments" SET "cancel_reason" = 'staff', "cancelled_at" = "updated_at" WHERE "payment_status" = 'cancelled' AND "cancel_reason" IS NULL;--> statement-breakpoint
-- The running session is Active (fee rules R22); nothing moved status before.
UPDATE "academic_years" SET "status" = 'active' WHERE "is_current" = true AND "status" = 'upcoming';--> statement-breakpoint
ALTER TABLE "fee_installments" ADD CONSTRAINT "fee_installments_cancel_reason_shape" CHECK (("payment_status" = 'cancelled') = ("cancel_reason" IS NOT NULL));
