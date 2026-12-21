ALTER TYPE "public"."authz_audit_action" ADD VALUE 'portal_code_issued';--> statement-breakpoint
CREATE TABLE "family_join_codes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "family_join_codes" ADD CONSTRAINT "family_join_codes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_join_codes" ADD CONSTRAINT "family_join_codes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_join_codes" ADD CONSTRAINT "family_join_codes_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "family_join_codes_user_idx" ON "family_join_codes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "family_join_codes_open_idx" ON "family_join_codes" USING btree ("user_id","organization_id") WHERE "family_join_codes"."used_at" IS NULL AND "family_join_codes"."revoked_at" IS NULL;