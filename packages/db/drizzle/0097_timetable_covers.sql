CREATE TABLE "timetable_covers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"date" date NOT NULL,
	"owner_id" uuid NOT NULL,
	"period" smallint NOT NULL,
	"away_staff_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timetable_covers_someone_else" CHECK ("timetable_covers"."staff_id" <> "timetable_covers"."away_staff_id"),
	CONSTRAINT "timetable_covers_period" CHECK ("timetable_covers"."period" BETWEEN 0 AND 23)
);
--> statement-breakpoint
ALTER TABLE "timetable_covers" ADD CONSTRAINT "timetable_covers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_covers" ADD CONSTRAINT "timetable_covers_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_covers" ADD CONSTRAINT "timetable_covers_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_covers" ADD CONSTRAINT "timetable_covers_away_staff_id_staff_id_fk" FOREIGN KEY ("away_staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_covers" ADD CONSTRAINT "timetable_covers_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_covers" ADD CONSTRAINT "timetable_covers_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "timetable_covers_lesson_uq" ON "timetable_covers" USING btree ("school_id","date","owner_id","period","away_staff_id");--> statement-breakpoint
CREATE INDEX "timetable_covers_org_idx" ON "timetable_covers" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "timetable_covers_year_idx" ON "timetable_covers" USING btree ("academic_year_id");--> statement-breakpoint
CREATE INDEX "timetable_covers_staff_idx" ON "timetable_covers" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "timetable_covers_away_idx" ON "timetable_covers" USING btree ("away_staff_id");