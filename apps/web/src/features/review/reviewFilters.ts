import { flowCode } from "@em-money/core/flowNumbers";
import { flowLabels, linkOf } from "@em-money/core/fundFlows";
import { accountLabel, kindLabels, type FundFlow, type Transaction, type Workspace } from "@em-money/core/model";

export const transactionTypes = {
	expense: "支出",
	income: "收入",
	transfer: "本人互轉",
	advance: "我先代墊",
	payable: "別人先代墊",
	repayment: "代墊回收",
	split: "互相代付",
	settlement: "信用卡繳款",
	resale: "商品轉賣",
	prefunded: "先收款後購買",
	receivable: "客戶待付款",
	investment: "投資交易"
} as const;
export type TransactionType = keyof typeof transactionTypes;
export type ReviewFilter = { query: string; type: string; category: string; subcategory: string; accountId: string };

/** Filter by the recognized transaction, not the internal review task that created it. */
export function recognizedType(row: Transaction, flows: FundFlow[]): TransactionType {
	const link = linkOf(row, flows),
		flow = link && flows.find(item => item.id === link.id);
	if (flow) return flow.kind;
	if (row.investmentAction && row.kind !== "income" && !["deposit", "withdrawal", "tip_in", "tip_out"].includes(row.investmentAction)) return "investment";
	return row.kind;
}
export const isOpenReview = (row: Transaction) => row.status === "pending" && row.review !== "meal";
export function matchesReviewFilter(row: Transaction, filter: ReviewFilter, data: Workspace, flows: FundFlow[]) {
	const type = recognizedType(row, flows);
	if (filter.type && filter.type !== type) return false;
	if (filter.category === "unclassified" ? !!row.category || type === "transfer" : filter.category && (type === "transfer" || row.category !== filter.category)) return false;
	if (filter.subcategory && row.subcategory !== filter.subcategory) return false;
	if (filter.accountId && row.account !== filter.accountId && row.peer?.account !== filter.accountId) return false;
	if (!filter.query.trim()) return true;
	const link = linkOf(row, flows),
		flow = link && flows.find(item => item.id === link.id);
	const accounts = data.accounts.filter(account => account.id === row.account || account.id === row.peer?.account);
	const terms = [
		row.name,
		row.raw,
		row.memo,
		row.category,
		row.subcategory,
		row.meal,
		kindLabels[row.kind],
		transactionTypes[type],
		...(type === "transfer" ? ["轉給自己", "自己互轉", "自己轉帳"] : []),
		...accounts.map(account => accountLabel(account, data.sources)),
		link?.id,
		flow && flowCode(flow),
		flow?.name,
		flow?.from,
		flow?.via,
		flow?.to,
		flow && flowLabels[flow.kind]
	]
		.filter(Boolean)
		.join(" ")
		.normalize("NFKC")
		.toLowerCase();
	return terms.includes(filter.query.trim().normalize("NFKC").toLowerCase());
}
