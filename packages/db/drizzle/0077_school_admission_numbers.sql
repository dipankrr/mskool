ALTER TABLE "schools" ADD COLUMN "admission_number_auto" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "admission_number_prefix" varchar(20) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "admission_number_digits" smallint;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "admission_number_start" integer;