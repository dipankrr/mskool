type Row = { workingDays: number; attendancePercentage: string | null; soFar?: { workingDays: number; percentage: string } | null };

/**
 * An attendance summary as it stands today. The stored row counts every
 * working day of its month, term or session, the ones still to come too.
 */
export const soFar = <T extends Row>(row: T): T =>
  row.soFar === undefined ? row : { ...row, workingDays: row.soFar?.workingDays ?? 0, attendancePercentage: row.soFar?.percentage ?? null };
