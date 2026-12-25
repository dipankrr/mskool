CREATE TYPE "public"."staff_break_kind" AS ENUM('away', 'suspended', 'moved');--> statement-breakpoint
ALTER TYPE "public"."payroll_line_kind" ADD VALUE 'days';--> statement-breakpoint
CREATE TABLE "staff_breaks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"kind" "staff_break_kind" NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff_breaks" ADD CONSTRAINT "staff_breaks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_breaks" ADD CONSTRAINT "staff_breaks_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_breaks" ADD CONSTRAINT "staff_breaks_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_breaks" ADD CONSTRAINT "staff_breaks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_breaks_staff_idx" ON "staff_breaks" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "staff_breaks_school_kind_idx" ON "staff_breaks" USING btree ("school_id","kind");--> statement-breakpoint
CREATE INDEX "staff_breaks_org_idx" ON "staff_breaks" USING btree ("organization_id");--> statement-breakpoint
-- People suspended now: from the day it was recorded.
INSERT INTO "staff_breaks" ("organization_id", "school_id", "staff_id", "kind", "from_date", "created_by")
SELECT s."organization_id", s."school_id", s."id", 'suspended', (coalesce(a."created_at", s."updated_at") AT TIME ZONE 'Asia/Kolkata')::date, a."actor_user_id"
FROM "staff" s
LEFT JOIN LATERAL (
  SELECT l."created_at", l."actor_user_id" FROM "authz_audit_log" l
  WHERE l."organization_id" = s."organization_id" AND l."action" = 'staff_suspended' AND l."scope_id" = s."id"
  ORDER BY l."created_at" DESC LIMIT 1
) a ON true
WHERE s."status" = 'suspended';
--> statement-breakpoint
-- Moves so far, from the record of who did them.
INSERT INTO "staff_breaks" ("organization_id", "school_id", "staff_id", "kind", "from_date", "created_by")
SELECT s."organization_id", c."id", s."id", 'moved', (l."created_at" AT TIME ZONE 'Asia/Kolkata')::date, l."actor_user_id"
FROM "authz_audit_log" l
JOIN "staff" s ON s."id" = l."scope_id" AND s."organization_id" = l."organization_id"
JOIN "schools" c ON c."id"::text = l."details"->>'from' AND c."organization_id" = l."organization_id"
WHERE l."action" = 'staff_moved';
