ALTER TYPE "public"."fee_due_cancel_reason" ADD VALUE 'moved';--> statement-breakpoint
ALTER TABLE "fee_installments" ADD COLUMN "price_history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "student_fee_assignments" ADD COLUMN "plans" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "student_fee_assignments" ADD COLUMN "plan_moves" jsonb DEFAULT '[]'::jsonb NOT NULL;