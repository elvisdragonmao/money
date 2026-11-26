import { applyRule, matchKeyword, type Workspace } from "../../data/model.ts";

export function reapplyRules(data: Workspace) {
	let checked = 0,
		matched = 0,
		changed = 0;
	const transactions = data.transactions.map(row => {
		if (row.status !== "pending") return row;
		checked++;
		// Missing meals and investment principal movements keep their existing recognition flow.
		if (row.review === "meal" || (row.investmentAction && row.kind !== "income")) return row;
		const text = [row.name, row.raw, ...Object.values(row.bankFields ?? {})].filter(Boolean).join(" ");
		const merchant = matchKeyword(text, data.rules, "merchant");
		const payment = matchKeyword(text, data.rules, "payment");
		if (!merchant && !payment) return row;
		matched++;
		const next = { ...applyRule(row, data.rules), ...(payment ? { payment: payment.name } : {}) };
		if (JSON.stringify(next) === JSON.stringify(row)) return row;
		changed++;
		return next;
	});
	return { transactions, checked, matched, changed };
}
