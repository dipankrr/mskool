ALTER TABLE "fee_line_periods" ADD COLUMN "amount_changed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL;--> statement-breakpoint
CREATE FUNCTION fee_line_periods_price_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.amount_changed_at := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER fee_line_periods_price_changed BEFORE UPDATE OF amount ON fee_line_periods
  FOR EACH ROW WHEN (OLD.amount IS DISTINCT FROM NEW.amount) EXECUTE FUNCTION fee_line_periods_price_changed();
