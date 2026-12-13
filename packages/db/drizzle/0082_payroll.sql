CREATE TYPE "public"."pay_kind" AS ENUM('monthly', 'daily', 'none');--> statement-breakpoint
CREATE TYPE "public"."payroll_entry_kind" AS ENUM('opening_due', 'opening_due_changed', 'opening_due_closed', 'month_added', 'month_changed', 'payment', 'payment_cancelled', 'advance_opening', 'advance_given', 'advance_taken_back', 'advance_returned', 'advance_closed');--> statement-breakpoint
CREATE TYPE "public"."salary_payment_mode" AS ENUM('bank_transfer', 'cash', 'upi', 'cheque');--> statement-breakpoint
CREATE TABLE "payroll_ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"kind" "payroll_entry_kind" NOT NULL,
	"due_change" numeric(12, 2) DEFAULT '0' NOT NULL,
	"advance_change" numeric(12, 2) DEFAULT '0' NOT NULL,
	"month" varchar(7),
	"entry_date" date NOT NULL,
	"note" varchar(500),
	"slip_id" uuid,
	"payment_id" uuid,
	"advance_id" uuid,
	"opening_due_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll_months" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"month" varchar(7) NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"added_by" text
);
--> statement-breakpoint
CREATE TABLE "payroll_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"first_month" varchar(7) NOT NULL,
	"due_day" integer DEFAULT 1 NOT NULL,
	"started_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_settings_due_day_range" CHECK ("due_day" BETWEEN 1 AND 28),
	CONSTRAINT "payroll_settings_first_month_shape" CHECK ("first_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "salary_opening_dues" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"paid" numeric(12, 2) DEFAULT '0' NOT NULL,
	"note" varchar(255),
	"closed_at" timestamp with time zone,
	"closed_reason" varchar(255),
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "salary_opening_dues_paid_capped" CHECK ("amount" > 0 AND "paid" >= 0 AND "paid" <= "amount")
);
--> statement-breakpoint
CREATE TABLE "salary_payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"slip_id" uuid,
	"opening_due_id" uuid,
	"amount" numeric(12, 2) NOT NULL,
	"paid_on" date NOT NULL,
	"mode" "salary_payment_mode" NOT NULL,
	"reference" varchar(100),
	"batch_id" uuid NOT NULL,
	"created_by" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancel_reason" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "salary_payments_amount_positive" CHECK ("amount" > 0),
	CONSTRAINT "salary_payments_one_target" CHECK (num_nonnulls("slip_id", "opening_due_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "salary_slips" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"month" varchar(7) NOT NULL,
	"pay_kind" "pay_kind" NOT NULL,
	"salary" numeric(12, 2) NOT NULL,
	"days" numeric(4, 1) NOT NULL,
	"days_in_month" integer NOT NULL,
	"earned" numeric(12, 2) NOT NULL,
	"pf" numeric(12, 2) DEFAULT '0' NOT NULL,
	"esi" numeric(12, 2) DEFAULT '0' NOT NULL,
	"professional_tax" numeric(12, 2) DEFAULT '0' NOT NULL,
	"tds" numeric(12, 2) DEFAULT '0' NOT NULL,
	"advance" numeric(12, 2) DEFAULT '0' NOT NULL,
	"change" numeric(12, 2) DEFAULT '0' NOT NULL,
	"change_reason" varchar(255),
	"net" numeric(12, 2) NOT NULL,
	"paid" numeric(12, 2) DEFAULT '0' NOT NULL,
	"held_at" timestamp with time zone,
	"held_reason" varchar(255),
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "salary_slips_paid_capped" CHECK ("paid" >= 0 AND "paid" <= "net"),
	CONSTRAINT "salary_slips_adds_up" CHECK ("net" = "earned" - "pf" - "esi" - "professional_tax" - "tds" - "advance" + "change")
);
--> statement-breakpoint
CREATE TABLE "staff_advance_returns" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"advance_id" uuid NOT NULL,
	"slip_id" uuid,
	"amount" numeric(12, 2) NOT NULL,
	"returned_on" date NOT NULL,
	"note" varchar(255),
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_advance_returns_amount_valid" CHECK ("amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "staff_advances" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"given_on" date NOT NULL,
	"monthly" numeric(12, 2) NOT NULL,
	"take_back_from" varchar(7) NOT NULL,
	"reason" varchar(255),
	"before_mskool" boolean DEFAULT false NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_reason" varchar(255),
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_advances_amounts_valid" CHECK ("amount" > 0 AND "monthly" > 0)
);
--> statement-breakpoint
CREATE TABLE "staff_salaries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"pay_kind" "pay_kind" NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"pf" numeric(12, 2) DEFAULT '0' NOT NULL,
	"esi" numeric(12, 2) DEFAULT '0' NOT NULL,
	"professional_tax" numeric(12, 2) DEFAULT '0' NOT NULL,
	"tds" numeric(12, 2) DEFAULT '0' NOT NULL,
	"effective_from" date NOT NULL,
	"note" varchar(255),
	"created_by" text,
	"replaced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_salaries_amounts_valid" CHECK ("amount" >= 0 AND "pf" >= 0 AND "esi" >= 0 AND "professional_tax" >= 0 AND "tds" >= 0 AND ("pay_kind" = 'none' OR "amount" > 0))
);
--> statement-breakpoint
ALTER TABLE "payroll_ledger_entries" ADD CONSTRAINT "payroll_ledger_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ledger_entries" ADD CONSTRAINT "payroll_ledger_entries_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ledger_entries" ADD CONSTRAINT "payroll_ledger_entries_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ledger_entries" ADD CONSTRAINT "payroll_ledger_entries_slip_id_salary_slips_id_fk" FOREIGN KEY ("slip_id") REFERENCES "public"."salary_slips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ledger_entries" ADD CONSTRAINT "payroll_ledger_entries_payment_id_salary_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."salary_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ledger_entries" ADD CONSTRAINT "payroll_ledger_entries_advance_id_staff_advances_id_fk" FOREIGN KEY ("advance_id") REFERENCES "public"."staff_advances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ledger_entries" ADD CONSTRAINT "payroll_ledger_entries_opening_due_id_salary_opening_dues_id_fk" FOREIGN KEY ("opening_due_id") REFERENCES "public"."salary_opening_dues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_ledger_entries" ADD CONSTRAINT "payroll_ledger_entries_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_months" ADD CONSTRAINT "payroll_months_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_months" ADD CONSTRAINT "payroll_months_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_months" ADD CONSTRAINT "payroll_months_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_opening_dues" ADD CONSTRAINT "salary_opening_dues_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_opening_dues" ADD CONSTRAINT "salary_opening_dues_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_opening_dues" ADD CONSTRAINT "salary_opening_dues_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_opening_dues" ADD CONSTRAINT "salary_opening_dues_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_slip_id_salary_slips_id_fk" FOREIGN KEY ("slip_id") REFERENCES "public"."salary_slips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_opening_due_id_salary_opening_dues_id_fk" FOREIGN KEY ("opening_due_id") REFERENCES "public"."salary_opening_dues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_cancelled_by_user_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_slips" ADD CONSTRAINT "salary_slips_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_slips" ADD CONSTRAINT "salary_slips_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_slips" ADD CONSTRAINT "salary_slips_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_slips" ADD CONSTRAINT "salary_slips_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advance_returns" ADD CONSTRAINT "staff_advance_returns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advance_returns" ADD CONSTRAINT "staff_advance_returns_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advance_returns" ADD CONSTRAINT "staff_advance_returns_advance_id_staff_advances_id_fk" FOREIGN KEY ("advance_id") REFERENCES "public"."staff_advances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advance_returns" ADD CONSTRAINT "staff_advance_returns_slip_id_salary_slips_id_fk" FOREIGN KEY ("slip_id") REFERENCES "public"."salary_slips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advance_returns" ADD CONSTRAINT "staff_advance_returns_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advances" ADD CONSTRAINT "staff_advances_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advances" ADD CONSTRAINT "staff_advances_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advances" ADD CONSTRAINT "staff_advances_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_advances" ADD CONSTRAINT "staff_advances_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_salaries" ADD CONSTRAINT "staff_salaries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_salaries" ADD CONSTRAINT "staff_salaries_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_salaries" ADD CONSTRAINT "staff_salaries_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_salaries" ADD CONSTRAINT "staff_salaries_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_ledger_school_date_idx" ON "payroll_ledger_entries" USING btree ("school_id","entry_date");--> statement-breakpoint
CREATE INDEX "payroll_ledger_staff_date_idx" ON "payroll_ledger_entries" USING btree ("staff_id","entry_date");--> statement-breakpoint
CREATE INDEX "payroll_ledger_org_idx" ON "payroll_ledger_entries" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_months_school_month_uq" ON "payroll_months" USING btree ("school_id","month");--> statement-breakpoint
CREATE INDEX "payroll_months_org_idx" ON "payroll_months" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_settings_school_uq" ON "payroll_settings" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "payroll_settings_org_idx" ON "payroll_settings" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "salary_opening_dues_school_idx" ON "salary_opening_dues" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "salary_opening_dues_staff_idx" ON "salary_opening_dues" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "salary_opening_dues_org_idx" ON "salary_opening_dues" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_payments_batch_slip_uq" ON "salary_payments" USING btree ("batch_id","slip_id");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_payments_batch_opening_uq" ON "salary_payments" USING btree ("batch_id","opening_due_id");--> statement-breakpoint
CREATE INDEX "salary_payments_slip_idx" ON "salary_payments" USING btree ("slip_id");--> statement-breakpoint
CREATE INDEX "salary_payments_opening_idx" ON "salary_payments" USING btree ("opening_due_id");--> statement-breakpoint
CREATE INDEX "salary_payments_staff_idx" ON "salary_payments" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "salary_payments_school_date_idx" ON "salary_payments" USING btree ("school_id","paid_on");--> statement-breakpoint
CREATE INDEX "salary_payments_org_idx" ON "salary_payments" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_slips_staff_month_uq" ON "salary_slips" USING btree ("staff_id","month");--> statement-breakpoint
CREATE INDEX "salary_slips_school_month_idx" ON "salary_slips" USING btree ("school_id","month");--> statement-breakpoint
CREATE INDEX "salary_slips_org_idx" ON "salary_slips" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_advance_returns_advance_slip_uq" ON "staff_advance_returns" USING btree ("advance_id","slip_id");--> statement-breakpoint
CREATE INDEX "staff_advance_returns_slip_idx" ON "staff_advance_returns" USING btree ("slip_id");--> statement-breakpoint
CREATE INDEX "staff_advance_returns_org_idx" ON "staff_advance_returns" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "staff_advances_school_idx" ON "staff_advances" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "staff_advances_staff_idx" ON "staff_advances" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "staff_advances_org_idx" ON "staff_advances" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_salaries_staff_from_uq" ON "staff_salaries" USING btree ("staff_id","effective_from") WHERE "staff_salaries"."replaced_at" IS NULL;--> statement-breakpoint
CREATE INDEX "staff_salaries_school_idx" ON "staff_salaries" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "staff_salaries_org_idx" ON "staff_salaries" USING btree ("organization_id");--> statement-breakpoint
-- The payroll ledger is append-only (hard rule 3), enforced here like the fee
-- ledger's trigger in 0011: a rule kept only in the application protects
-- nothing when somebody has psql open. A mistake is put right by a new line.
CREATE OR REPLACE FUNCTION payroll_ledger_block_mutation()
RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION
        'payroll_ledger_entries is append-only (hard rule 3): % is forbidden. Corrections are new lines.',
        TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER payroll_ledger_append_only_trg
BEFORE UPDATE OR DELETE ON "payroll_ledger_entries"
FOR EACH ROW EXECUTE FUNCTION payroll_ledger_block_mutation();
--> statement-breakpoint
-- Existing organisations: the org admin holds everything. Nobody else starts
-- with salaries; the org admin gives them out in Roles & access.
INSERT INTO "org_role_permissions" ("organization_id", "role_type", "permission")
SELECT o."id", 'org_admin', p."permission"
FROM "organizations" o
CROSS JOIN (VALUES ('payroll:read'), ('payroll:manage'), ('payroll:pay')) AS p("permission")
ON CONFLICT ("organization_id", "role_type", "permission") DO NOTHING;
