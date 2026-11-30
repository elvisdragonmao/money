import { recognitionGaps } from "../../web/src/features/review/reviewQueue.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { isOpenReview, matchesReviewFilter, recognizedType } from "../../web/src/features/review/reviewFilters.ts";
import { emptyWorkspace } from "../src/workspace/bootstrap.ts";
import type { FundFlow, Transaction } from "@em-money/core/model";
const row = (extra: Partial<Transaction> = {}): Transaction => ({
	id: "food",
	name: "店家",
	date: "2026-11-29",
	account: "cash",
	amount: 100,
	kind: "expense",
	status: "pending",
	category: "餐飲",
	subcategory: "外食",
	...extra
});
const filter = { query: "", type: "", category: "", subcategory: "", accountId: "" };
test("filters recognized purposes and transfer flows instead of internal review reasons", () => {
	const data = emptyWorkspace();
	data.flowCases = [{ id: "f", name: "自己的帳戶", kind: "transfer", currency: "TWD", from: "銀行A", to: "銀行B", expectedOut: 100, expectedIn: 100 }];
	const food = row({ review: "category" }),
		transfer = row({ id: "move", review: "category", flowLink: { id: "f", side: "out" } });
	assert.equal(recognizedType(transfer, data.flowCases), "transfer");
	assert.deepEqual(recognitionGaps({ ...transfer, category: undefined }, data.flowCases), []);
	assert.equal(matchesReviewFilter(food, { ...filter, category: "餐飲" }, data, data.flowCases), true);
	assert.equal(matchesReviewFilter(transfer, { ...filter, category: "餐飲" }, data, data.flowCases), false);
	assert.equal(matchesReviewFilter(food, { ...filter, subcategory: "飲料" }, data, data.flowCases), false);
	for (const query of ["本人互轉", "轉給自己", "銀行B", "T1"]) {
		const flow: FundFlow = { ...data.flowCases[0], number: 1 };
		assert.equal(matchesReviewFilter(transfer, { ...filter, query }, data, [flow]), true);
	}
	assert.equal(matchesReviewFilter(transfer, { ...filter, type: "transfer" }, data, data.flowCases), true);
	assert.equal(matchesReviewFilter(food, { ...filter, type: "transfer" }, data, data.flowCases), false);
});
test("keeps missing meal placeholders exclusively outside all-unprocessed and distinguishes investment principal", () => {
	assert.equal(isOpenReview(row()), true);
	assert.equal(isOpenReview(row({ review: "meal", amount: 0 })), false);
	assert.equal(isOpenReview(row({ status: "done" })), false);
	assert.equal(recognizedType(row({ kind: "transfer", investmentAction: "buy" }), []), "investment");
	assert.equal(recognizedType(row({ kind: "transfer", investmentAction: "deposit" }), []), "transfer");
});
