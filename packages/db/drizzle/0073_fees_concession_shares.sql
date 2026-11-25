ALTER TABLE "fee_concessions" ADD COLUMN "covered_shares" jsonb;--> statement-breakpoint
CREATE INDEX "fee_installments_year_student_idx" ON "fee_installments" USING btree ("academic_year_id","student_id");--> statement-breakpoint
CREATE INDEX "opening_balances_year_student_idx" ON "opening_balances" USING btree ("academic_year_id","student_id");