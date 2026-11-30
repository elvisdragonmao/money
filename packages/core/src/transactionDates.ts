import type { Transaction } from "./model.ts";

/** The user's bookkeeping date is independent of the immutable source date. */
export function withTransactionDate(row: Transaction, date: string): Transaction {
	if (!row.externalKey) return { ...row, date };
	const sourceDate = row.sourceDate ?? row.date;
	return { ...row, date, sourceDate, dateOverride: date === sourceDate ? undefined : date };
}
