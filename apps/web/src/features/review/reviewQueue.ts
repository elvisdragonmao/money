import { recognizedType } from "./reviewFilters.ts";
import type { FundFlow, Transaction } from "@em-money/core/model";
import { linkOf } from "@em-money/core/fundFlows";

export const reviewViews = {
	open: "全部未處理",
	todo: "待處理",
	audit: "待審核",
	done: "已處理",
	missing: "缺少餐次",
	waiting: "等待入帳"
};
export type ReviewView = keyof typeof reviewViews;

export function recognitionGaps(row: Transaction, flows: FundFlow[]) {
	if (row.status !== "pending" || row.review === "meal") return [];
	const link = linkOf(row, flows);
	const gaps: string[] = [];
	const draft = row.fundingDraft;
	if (
		draft?.enabled &&
		(!link ||
			(draft.mode === "new" && (!draft.person.trim() || !draft.merchant.trim() || !draft.expected.trim() || !Number.isFinite(Number(draft.expected)) || Number(draft.expected) < 0)) ||
			(draft.mode === "existing" && draft.flowId !== link?.id))
	)
		gaps.push("代墊資訊");
	if (row.flowLink && !link) gaps.push("對應的資金流向");
	if (row.investmentAction && !["deposit", "withdrawal", "tip_in", "tip_out"].includes(row.investmentAction)) return gaps;
	if (recognizedType(row, flows) === "transfer" || row.review === "transfer") {
		if (!row.peer && !link) gaps.push("轉入帳戶與對應交易");
	} else if (row.kind === "advance" || row.kind === "split" || row.review === "advance") {
		if (!row.counterparty && !(row.flowLink && link)) gaps.push("代墊對象");
		if (row.own === undefined && !(row.flowLink && link)) gaps.push("個人自付金額");
	} else if ((row.kind === "expense" || row.kind === "income") && !row.category) {
		gaps.push("交易分類");
	}
	if (row.review === "invoice" && !row.invoice) gaps.push("對應的發票");
	return gaps;
}

export function reviewGroup(row: Transaction, gaps: string[]): Exclude<ReviewView, "open"> {
	if (row.status === "waiting") return "waiting";
	if (row.status === "done") return "done";
	if (row.review === "meal") return "missing";
	return gaps.length ? "todo" : "audit";
}
