CREATE TYPE "public"."notice_status" AS ENUM('waiting', 'returned', 'live', 'taken_back');--> statement-breakpoint
ALTER TYPE "public"."storage_purpose" ADD VALUE 'notice_file';--> statement-breakpoint
CREATE TABLE "notice_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"notice_id" uuid NOT NULL,
	"object_id" uuid NOT NULL,
	"name" varchar(160) NOT NULL,
	"position" smallint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notice_messages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"thread_id" uuid NOT NULL,
	"client_key" uuid NOT NULL,
	"from_school" boolean NOT NULL,
	"author_user_id" text NOT NULL,
	"body" varchar(1000) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notice_targets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"notice_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"section_id" uuid
);
--> statement-breakpoint
CREATE TABLE "notice_threads" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"notice_id" uuid NOT NULL,
	"student_id" uuid,
	"user_id" text,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"needs_answer" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notice_threads_one_side_chk" CHECK (("notice_threads"."student_id" IS NULL) <> ("notice_threads"."user_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid,
	"client_key" uuid NOT NULL,
	"tag" varchar(24) NOT NULL,
	"title" varchar(120) NOT NULL,
	"body" text NOT NULL,
	"to_families" boolean NOT NULL,
	"to_staff" boolean NOT NULL,
	"whole_school" boolean NOT NULL,
	"replies_on" boolean DEFAULT true NOT NULL,
	"status" "notice_status" NOT NULL,
	"publish_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"return_note" varchar(500),
	"taken_back_by" text,
	"taken_back_at" timestamp with time zone,
	"edited_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notices_someone_chk" CHECK ("notices"."to_families" OR "notices"."to_staff"),
	CONSTRAINT "notices_live_has_time_chk" CHECK ("notices"."status" <> 'live' OR "notices"."publish_at" IS NOT NULL),
	CONSTRAINT "notices_families_have_year_chk" CHECK (NOT "notices"."to_families" OR "notices"."academic_year_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "notice_approval" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notice_files" ADD CONSTRAINT "notice_files_notice_id_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."notices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_files" ADD CONSTRAINT "notice_files_object_id_storage_objects_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."storage_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_messages" ADD CONSTRAINT "notice_messages_thread_id_notice_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."notice_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_messages" ADD CONSTRAINT "notice_messages_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_targets" ADD CONSTRAINT "notice_targets_notice_id_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."notices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_targets" ADD CONSTRAINT "notice_targets_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_targets" ADD CONSTRAINT "notice_targets_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_threads" ADD CONSTRAINT "notice_threads_notice_id_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."notices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_threads" ADD CONSTRAINT "notice_threads_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_threads" ADD CONSTRAINT "notice_threads_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_taken_back_by_user_id_fk" FOREIGN KEY ("taken_back_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notice_files_object_uq" ON "notice_files" USING btree ("object_id");--> statement-breakpoint
CREATE INDEX "notice_files_notice_idx" ON "notice_files" USING btree ("notice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notice_messages_client_key_uq" ON "notice_messages" USING btree ("thread_id","client_key");--> statement-breakpoint
CREATE INDEX "notice_messages_thread_idx" ON "notice_messages" USING btree ("thread_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notice_targets_class_uq" ON "notice_targets" USING btree ("notice_id","class_id") WHERE section_id IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "notice_targets_section_uq" ON "notice_targets" USING btree ("notice_id","section_id") WHERE section_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notice_targets_class_idx" ON "notice_targets" USING btree ("class_id");--> statement-breakpoint
CREATE INDEX "notice_targets_section_idx" ON "notice_targets" USING btree ("section_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notice_threads_student_uq" ON "notice_threads" USING btree ("notice_id","student_id") WHERE student_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "notice_threads_user_uq" ON "notice_threads" USING btree ("notice_id","user_id") WHERE user_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notice_threads_student_idx" ON "notice_threads" USING btree ("student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notices_client_key_uq" ON "notices" USING btree ("organization_id","client_key");--> statement-breakpoint
CREATE INDEX "notices_school_idx" ON "notices" USING btree ("school_id","publish_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notices_year_idx" ON "notices" USING btree ("academic_year_id","publish_at" DESC NULLS LAST) WHERE status = 'live' AND to_families;--> statement-breakpoint
CREATE INDEX "notices_author_idx" ON "notices" USING btree ("created_by");--> statement-breakpoint
-- Subject teachers write to the families of their own sections (ADR-119).
-- Existing organisations get the same default a new one does.
INSERT INTO "org_role_permissions" ("organization_id", "role_type", "permission")
SELECT o."id", 'subject_teacher', 'announcement:create' FROM "organizations" o
ON CONFLICT ("organization_id", "role_type", "permission") DO NOTHING;
