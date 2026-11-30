import assert from "node:assert/strict";
import { test } from "node:test";
import { withTransactionDate } from "@em-money/core/transactionDates";
import { emptyWorkspace } from "../src/workspace/bootstrap.ts";
import { preserveSyncedData } from "../src/workspace/merge.ts";
import { importStatement } from "../src/sync/importStatement.ts";
import { bankStatement } from "../src/sync/statement.ts";
import { missingMeals } from "@em-money/core/missingMeals";

test("a corrected bookkeeping date survives sync while source dates and financial evidence remain protected", () => {
	const statement = (date = "2026-11-18") =>
		bankStatement({
			accounts: [{ key: "a", name: "簽帳卡", currency: "TWD", balanceMinor: 100000 }],
			transactions: [{ id: "one", account: "a", date, posted: "2026-11-20", memo: "早餐店", amountMinor: -10000 }]
		});
	let data = importStatement(emptyWorkspace(), "chinatrust", statement()).data;
	const original = data.transactions[0];
	data.transactions[0] = { ...original, category: "餐飲", subcategory: "外食", meal: "早餐", autoSubcategory: false };
	const dateEdit = withTransactionDate(data.transactions[0], "2026-11-17");
	const saved = preserveSyncedData(data, { ...data, transactions: [{ ...dateEdit, amount: 1, sourceDate: "2000-01-01", posted: "2000-01-01", raw: "fake" }] });
	const row = saved.transactions[0];
	assert.equal(row.date, "2026-11-17");
	assert.equal(row.sourceDate, "2026-11-18");
	assert.equal(row.dateOverride, "2026-11-17");
	assert.equal(row.amount, 100);
	assert.equal(row.posted, "2026-11-20");
	assert.equal(row.raw, original.raw);
	const synced = importStatement(saved, "chinatrust", statement());
	assert.equal(synced.duplicates, 1);
	assert.equal(synced.data.transactions[0].date, "2026-11-17");
	const updated = importStatement(synced.data, "chinatrust", statement("2026-11-19")).data;
	assert.equal(updated.transactions[0].date, "2026-11-17");
	assert.equal(updated.transactions[0].sourceDate, "2026-11-19");
	const reset = preserveSyncedData(updated, { ...updated, transactions: [withTransactionDate(updated.transactions[0], "2026-11-19")] });
	assert.equal(reset.transactions[0].date, "2026-11-19");
	assert.equal(reset.transactions[0].dateOverride, undefined);
	const missing = missingMeals(saved, "2026-11-17", "2026-11-18", new Date("2026-11-20T15:00:00Z"));
	assert.equal(
		missing.some(r => r.date === "2026-11-17" && r.meal === "早餐"),
		false
	);
	assert.equal(
		missing.some(r => r.date === "2026-11-18" && r.meal === "早餐"),
		true
	);
});
