-- ADR-082 follow-up: 0072 made only the current session "active". A session that
-- ended before the current one began is past, not upcoming: mark it closing, so
-- it bills nothing new and a person can close it (closing carries its unpaid
-- fees forward).
UPDATE "academic_years" AS y
SET "status" = 'closing'
FROM "academic_years" AS c
WHERE c."school_id" = y."school_id"
  AND c."is_current" = true
  AND y."status" = 'upcoming'
  AND y."end_date" < c."start_date";
