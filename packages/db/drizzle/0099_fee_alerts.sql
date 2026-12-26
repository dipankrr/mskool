CREATE TABLE "fee_alerts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"organization_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"student_id" uuid,
	"rule" varchar(20) NOT NULL,
	"problem_key" text NOT NULL,
	"message" text NOT NULL,
	"found_by" varchar(60) NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"told_at" timestamp with time zone,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "fee_installments" ADD COLUMN "forgiven_amount" numeric(10, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "fee_line_periods" ADD COLUMN "amount_changed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL;--> statement-breakpoint
ALTER TABLE "fee_alerts" ADD CONSTRAINT "fee_alerts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_alerts" ADD CONSTRAINT "fee_alerts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_alerts" ADD CONSTRAINT "fee_alerts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fee_alerts_open_uq" ON "fee_alerts" USING btree ("school_id","problem_key") WHERE resolved_at IS NULL;--> statement-breakpoint
CREATE FUNCTION fee_line_periods_price_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.amount_changed_at := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER fee_line_periods_price_changed BEFORE UPDATE OF amount ON fee_line_periods
  FOR EACH ROW WHEN (OLD.amount IS DISTINCT FROM NEW.amount) EXECUTE FUNCTION fee_line_periods_price_changed();
