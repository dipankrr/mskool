DROP INDEX "classes_school_order_uq";--> statement-breakpoint
DROP INDEX "classes_school_name_uq";--> statement-breakpoint
DROP INDEX "sections_year_class_name_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "classes_school_order_uq" ON "classes" USING btree ("school_id","numeric_order") WHERE "classes"."is_active" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "classes_school_name_uq" ON "classes" USING btree ("school_id","name") WHERE "classes"."is_active" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "sections_year_class_name_uq" ON "sections" USING btree ("academic_year_id","class_id","name") WHERE "sections"."status" = 'active';