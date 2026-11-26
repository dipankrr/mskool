ALTER TABLE "fee_installments" ADD COLUMN "restored_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fee_installments" ADD COLUMN "restored_by" text;--> statement-breakpoint
ALTER TABLE "fee_installments" ADD COLUMN "restore_note" varchar(255);--> statement-breakpoint
ALTER TABLE "fee_installments" ADD CONSTRAINT "fee_installments_restored_by_user_id_fk" FOREIGN KEY ("restored_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;