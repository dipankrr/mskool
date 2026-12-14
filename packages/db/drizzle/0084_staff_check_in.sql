CREATE TYPE "public"."staff_check_in_state" AS ENUM('counted', 'waiting', 'approved', 'refused', 'noted');--> statement-breakpoint
CREATE TYPE "public"."staff_check_in_way" AS ENUM('off', 'auto', 'office');--> statement-breakpoint
CREATE TABLE "staff_check_ins" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"date" date NOT NULL,
	"tapped_at" timestamp with time zone NOT NULL,
	"tap_id" uuid NOT NULL,
	"distance" integer NOT NULL,
	"accuracy" integer NOT NULL,
	"phone_id" varchar(64) NOT NULL,
	"phone_name" varchar(80),
	"phone_owner_id" uuid,
	"reasons" text[] DEFAULT '{}'::text[] NOT NULL,
	"note" varchar(255),
	"late_minutes" integer,
	"state" "staff_check_in_state" NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"refusal" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_phones" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"phone_id" varchar(64) NOT NULL,
	"phone_name" varchar(80),
	"replaced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "check_in_way" "staff_check_in_way" DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "check_in_since" date;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "place_lat" double precision;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "place_lng" double precision;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "place_radius" integer DEFAULT 150 NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "teaching_starts_at" time DEFAULT '09:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "office_starts_at" time DEFAULT '09:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD COLUMN "spare_minutes" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_check_ins" ADD CONSTRAINT "staff_check_ins_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_check_ins" ADD CONSTRAINT "staff_check_ins_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_check_ins" ADD CONSTRAINT "staff_check_ins_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_check_ins" ADD CONSTRAINT "staff_check_ins_phone_owner_id_staff_id_fk" FOREIGN KEY ("phone_owner_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_check_ins" ADD CONSTRAINT "staff_check_ins_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_phones" ADD CONSTRAINT "staff_phones_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_phones" ADD CONSTRAINT "staff_phones_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_phones" ADD CONSTRAINT "staff_phones_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_check_ins_tap_uq" ON "staff_check_ins" USING btree ("tap_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_check_ins_live_uq" ON "staff_check_ins" USING btree ("staff_id","date") WHERE "staff_check_ins"."state" <> 'refused';--> statement-breakpoint
CREATE INDEX "staff_check_ins_school_date_idx" ON "staff_check_ins" USING btree ("school_id","date");--> statement-breakpoint
CREATE INDEX "staff_check_ins_waiting_idx" ON "staff_check_ins" USING btree ("school_id") WHERE "staff_check_ins"."state" = 'waiting';--> statement-breakpoint
CREATE INDEX "staff_check_ins_org_idx" ON "staff_check_ins" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_phones_live_uq" ON "staff_phones" USING btree ("staff_id") WHERE "staff_phones"."replaced_at" is null;--> statement-breakpoint
CREATE INDEX "staff_phones_phone_idx" ON "staff_phones" USING btree ("organization_id","phone_id");--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_place" CHECK ("staff_attendance_settings"."check_in_way" = 'off' or ("staff_attendance_settings"."place_lat" is not null and "staff_attendance_settings"."place_lng" is not null));--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_radius" CHECK ("staff_attendance_settings"."place_radius" between 50 and 1000);--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_spare" CHECK ("staff_attendance_settings"."spare_minutes" between 0 and 120);