CREATE TYPE "public"."staff_start_from" AS ENUM('own', 'timetable', 'group');--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "teaching_day_starts" jsonb;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "office_day_starts" jsonb;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "teachers_from_timetable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_check_ins" ADD COLUMN "starts_at" time;--> statement-breakpoint
ALTER TABLE "staff_check_ins" ADD COLUMN "starts_from" "staff_start_from";--> statement-breakpoint
ALTER TABLE "staff_work_profiles" ADD COLUMN "starts" jsonb;