import { isFlowTransfer, isMealReimbursement, matchKeyword, standardAmount, tidyAmount, type FundFlow, type Rule, type Transaction, type Workspace } from "./model.ts";

/**
 * Personal spending rows: confirmed expenses, plus the personal share (`own`) of advances and split bills.
 * Transfers between own accounts and meal reimbursements are not spending.
 */
export const expenseRows = (rows: Transaction[], flows: FundFlow[] | undefined) =>
	rows
		.filter(row => row.status === "done" && !row.skip && !row.cancelled && !isFlowTransfer(row) && !isMealReimbursement(row, flows))
		.flatMap(row => (row.kind === "expense" ? [row] : (row.kind === "advance" || row.kind === "split") && row.own ? [{ ...row, amount: row.own }] : []));

export const incomeRows = (rows: Transaction[]) => rows.filter(row => row.status === "done" && !row.skip && !row.cancelled && row.kind === "income" && !isFlowTransfer(row));

/**
 * The merchant a row belongs to: the name its merchant rule maps it to, or its own name. Rules rename rows only when
 * they are imported or still pending, so older rows can keep the bank's wording (連加*統一超商 instead of 7-11).
 */
export function merchantName(row: Transaction, rules: Rule[]) {
	const text = [row.name, row.raw, ...Object.values(row.bankFields ?? {})].filter(Boolean).join(" ");
	return matchKeyword(text, rules, "merchant")?.name || row.name;
}

/** Sums rows by a key in TWD, largest group first. */
export function groupRows(rows: Transaction[], data: Workspace, key: (row: Transaction) => string) {
	const groups = new Map<string, { value: number; rows: Transaction[] }>();
	for (const row of rows) {
		const name = key(row);
		const group = groups.get(name) ?? { value: 0, rows: [] };
		group.value += standardAmount(row, data.accounts);
		group.rows.push(row);
		groups.set(name, group);
	}
	return [...groups].map(([name, group]) => ({ name, value: tidyAmount(group.value), rows: group.rows })).sort((a, b) => b.value - a.value);
}

export function median(values: number[]) {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return !sorted.length ? undefined : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
