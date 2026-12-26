CREATE TABLE "fee_old_classes" (
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"register_total" numeric(12, 2),
	"started_at" timestamp with time zone,
	"started_by" text,
	"finished_at" timestamp with time zone,
	"finished_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_old_classes_academic_year_id_class_id_pk" PRIMARY KEY("academic_year_id","class_id")
);
--> statement-breakpoint
CREATE TABLE "fee_old_rows" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"values" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"save_error" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fee_payments" ADD COLUMN "paper_receipt_number" varchar(50);--> statement-breakpoint
ALTER TABLE "fee_session_settings" ADD COLUMN "bill_from_start" boolean;--> statement-breakpoint
ALTER TABLE "fee_old_classes" ADD CONSTRAINT "fee_old_classes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_classes" ADD CONSTRAINT "fee_old_classes_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_classes" ADD CONSTRAINT "fee_old_classes_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_classes" ADD CONSTRAINT "fee_old_classes_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_classes" ADD CONSTRAINT "fee_old_classes_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_classes" ADD CONSTRAINT "fee_old_classes_finished_by_user_id_fk" FOREIGN KEY ("finished_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_rows" ADD CONSTRAINT "fee_old_rows_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_rows" ADD CONSTRAINT "fee_old_rows_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_rows" ADD CONSTRAINT "fee_old_rows_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_rows" ADD CONSTRAINT "fee_old_rows_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_old_rows" ADD CONSTRAINT "fee_old_rows_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fee_old_classes_school_idx" ON "fee_old_classes" USING btree ("school_id","academic_year_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_old_rows_student_year_uq" ON "fee_old_rows" USING btree ("student_id","academic_year_id");--> statement-breakpoint
CREATE INDEX "fee_old_rows_school_year_idx" ON "fee_old_rows" USING btree ("school_id","academic_year_id");