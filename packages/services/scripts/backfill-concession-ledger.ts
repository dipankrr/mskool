/**
 * One-off: brings concessions already on dues into the ledger.
 *
 * Concessions reach the ledger as they land on billed months
 * (`syncConcessionLedger`). Fee records that had concessions before that
 * change have none in the ledger until something touches them. This posts the
 * difference for every such record now, as one dated-today row each. It is
 * safe to run more than once: a record already in step writes nothing.
 *
 *   cd packages/services
 *   npx tsx --env-file=../../.env scripts/backfill-concession-ledger.ts
 */
import { db } from "@repo/db";
import { feeInstallments } from "@repo/db/schema";
import { gt, isNotNull, and } from "drizzle-orm";
import { syncConcessionLedger } from "../src/fees-billing.service";

async function main() {
  const records = await db
    .selectDistinct({ id: feeInstallments.studentFeeAssignmentId })
    .from(feeInstallments)
    .where(
      and(
        isNotNull(feeInstallments.studentFeeAssignmentId),
        gt(feeInstallments.concessionAmount, "0"),
      ),
    );

  let done = 0;
  for (const record of records) {
    if (!record.id) continue;
    await syncConcessionLedger(db, record.id);
    done += 1;
  }
  console.log(`Checked ${done} fee records with concessions.`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
