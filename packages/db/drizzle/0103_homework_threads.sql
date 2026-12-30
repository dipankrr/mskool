ALTER TABLE "assignment_comments" ADD COLUMN "from_staff" boolean;--> statement-breakpoint
ALTER TABLE "assignment_comments" ADD COLUMN "staff_seen_at" timestamp with time zone;--> statement-breakpoint
-- Who wrote each old message: the family when their login covers a child who was
-- given this homework, else the staff. A teacher who is also a parent at the
-- school was shown as a parent everywhere before this.
UPDATE "assignment_comments" c SET
  "from_staff" = NOT EXISTS (
    SELECT 1 FROM "student_portal_access" p
    JOIN "student_enrollments" e ON e."student_id" = p."student_id"
    JOIN "student_assignments" sa ON sa."student_enrollment_id" = e."id"
    WHERE p."user_id" = c."author_user_id" AND sa."assignment_id" = c."assignment_id"
  ),
  -- Old questions start as read, so nobody opens the app to a pile of them.
  "staff_seen_at" = now();--> statement-breakpoint
ALTER TABLE "assignment_comments" ALTER COLUMN "from_staff" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "assignment_comments_new_idx" ON "assignment_comments" USING btree ("school_id","assignment_id") WHERE staff_seen_at IS NULL AND NOT from_staff AND NOT is_deleted;
