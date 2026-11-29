import { recognizeOwnTransfers } from "@em-money/core/ownTransfers";
import { applyRule, matchKeyword, type Workspace } from "@em-money/core/model";
import { withInferredMeals } from "@em-money/core/meals";

/** Rebuild every unconfirmed suggestion from source evidence, including manually edited pending values. */
export function reapplyRules(data: Workspace) {
	let checked = 0,
		matched = 0;
	const transactions = data.transactions.map(row => {
		if (row.status !== "pending" || row.cancelled || row.skip) return row;
		checked++;
		if (row.review === "meal" || (row.investmentAction && row.kind !== "income")) return row;
		const fields = row.bankFields ?? {};
		const sourceName = [fields["說明"], fields["摘要"], fields["名稱"], fields["商品標題"], row.raw].find(value => value?.trim());
		const text = [row.raw, ...Object.values(fields), ...(!sourceName ? [row.name] : [])].filter(Boolean).join(" ");
		const merchant = matchKeyword(text, data.rules, "merchant");
		const payment = matchKeyword(text, data.rules, "payment");
		if (merchant || payment) matched++;
		const base = { ...row, name: sourceName?.split(/\r?\n/)[0].trim() || row.name, category: undefined, subcategory: undefined, meal: undefined, autoSubcategory: undefined, payment: undefined };
		const next = { ...applyRule(base, merchant ? [merchant] : []), ...(payment ? { payment: payment.name } : {}) };
		return JSON.stringify(next) === JSON.stringify(row) ? row : next;
	});
	const inferred = withInferredMeals({ ...data, transactions });
	// Inference uses confirmed meals as anchors, but this action only writes pending rows.
	inferred.transactions = inferred.transactions.map((row, index) => (data.transactions[index].status === "pending" ? row : data.transactions[index]));
	const recognized = recognizeOwnTransfers(inferred);
	recognized.transactions = recognized.transactions.map((row, index) => (data.transactions[index].status === "pending" ? row : data.transactions[index]));
	const oldFlows = new Set((data.flowCases ?? []).map(flow => flow.id));
	const newFlows = (recognized.flowCases ?? []).filter(flow => !oldFlows.has(flow.id));
	const changed = recognized.transactions.filter((row, index) => JSON.stringify(row) !== JSON.stringify(data.transactions[index])).length;
	return { transactions: recognized.transactions, checked, matched, changed, newFlows };
}
