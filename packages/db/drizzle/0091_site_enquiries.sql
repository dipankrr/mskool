CREATE TYPE "public"."site_enquiry_status" AS ENUM('new', 'contacted', 'visited', 'admitted', 'closed');--> statement-breakpoint
CREATE TABLE "site_enquiries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"parent_name" varchar(120) NOT NULL,
	"phone" varchar(20) NOT NULL,
	"child_name" varchar(120),
	"class_name" varchar(60),
	"message" varchar(1000),
	"status" "site_enquiry_status" DEFAULT 'new' NOT NULL,
	"note" varchar(1000),
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_enquiries" ADD CONSTRAINT "site_enquiries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_enquiries" ADD CONSTRAINT "site_enquiries_site_id_org_public_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."org_public_sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_enquiries" ADD CONSTRAINT "site_enquiries_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_enquiries_org_idx" ON "site_enquiries" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "site_enquiries_phone_idx" ON "site_enquiries" USING btree ("organization_id","phone","created_at");