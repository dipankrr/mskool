CREATE TABLE "school_setup" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"answered_at" timestamp with time zone,
	"answered_by" text,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "setup_step_skips" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"step" varchar(60) NOT NULL,
	"reason" varchar(255),
	"skipped_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "academic_years" ADD COLUMN "on_mskool_from" date;--> statement-breakpoint
ALTER TABLE "fee_session_settings" ADD COLUMN "taken_before_mskool" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "school_setup" ADD CONSTRAINT "school_setup_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_setup" ADD CONSTRAINT "school_setup_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_setup" ADD CONSTRAINT "school_setup_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_setup" ADD CONSTRAINT "school_setup_answered_by_user_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_step_skips" ADD CONSTRAINT "setup_step_skips_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_step_skips" ADD CONSTRAINT "setup_step_skips_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_step_skips" ADD CONSTRAINT "setup_step_skips_skipped_by_user_id_fk" FOREIGN KEY ("skipped_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "school_setup_school_uq" ON "school_setup" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "school_setup_org_idx" ON "school_setup" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "setup_step_skips_school_step_uq" ON "setup_step_skips" USING btree ("school_id","step");--> statement-breakpoint
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_on_mskool_inside" CHECK ("academic_years"."on_mskool_from" IS NULL OR ("academic_years"."on_mskool_from" >= "academic_years"."start_date" AND "academic_years"."on_mskool_from" <= "academic_years"."end_date"));