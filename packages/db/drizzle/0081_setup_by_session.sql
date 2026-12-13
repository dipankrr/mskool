ALTER TABLE "academic_years" ADD COLUMN "attendance_from_start" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_step_skips" ADD COLUMN "academic_year_id" uuid;--> statement-breakpoint
ALTER TABLE "setup_step_skips" ADD CONSTRAINT "setup_step_skips_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Skips made so far belong to the session that was running.
UPDATE "setup_step_skips" s SET "academic_year_id" = y."id" FROM "academic_years" y WHERE y."school_id" = s."school_id" AND y."is_current";
