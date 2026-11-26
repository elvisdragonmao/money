import { recognizeOwnTransfers } from "@em-money/core/ownTransfers";
import { applyRule, matchKeyword, type Workspace } from "@em-money/core/model";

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
	const recognized = recognizeOwnTransfers({ ...data, transactions });
	const oldFlows = new Set((data.flowCases ?? []).map(flow => flow.id));
	const newFlows = (recognized.flowCases ?? []).filter(flow => !oldFlows.has(flow.id));
	const pairedIds = new Set(recognized.transactions.filter(row => row.flowLink && newFlows.some(flow => flow.id === row.flowLink!.id)).map(row => row.id));
	matched += transactions.filter((row, index) => pairedIds.has(row.id) && JSON.stringify(row) === JSON.stringify(data.transactions[index])).length;
	changed = recognized.transactions.filter((row, index) => JSON.stringify(row) !== JSON.stringify(data.transactions[index])).length;
	return { transactions: recognized.transactions, checked, matched, changed, newFlows };
}
