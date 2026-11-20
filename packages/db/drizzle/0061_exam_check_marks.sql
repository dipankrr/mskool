ALTER TABLE "schools" ADD COLUMN "check_marks_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "check_marks" boolean DEFAULT false NOT NULL;