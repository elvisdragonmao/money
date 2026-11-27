import assert from "node:assert/strict";
import { test } from "node:test";
import { expenseRows, groupRows, incomeRows, median } from "../src/analysis.ts";
import type { Transaction, Workspace } from "../src/model.ts";

const row = (id: string, extra: Partial<Transaction>): Transaction => ({ id, name: id, date: "2026-11-20", account: "cash", amount: 100, kind: "expense", status: "done", ...extra });
const data = { accounts: [{ id: "cash", name: "現金", type: "現金", currency: "TWD", balance: 0, tone: "amber" }] } as unknown as Workspace;

test("spending counts expenses and only the personal share of advances and split bills", () => {
	const rows = [
		row("meal", { category: "餐飲" }),
		row("advance", { kind: "advance", amount: 300, own: 100 }),
		row("split-unknown", { kind: "split", amount: 500 }),
		row("pending", { status: "pending" }),
		row("transfer", { flowLink: { id: "F", side: "out" } }),
		row("salary", { kind: "income", amount: 5000 })
	];
	assert.deepEqual(
		expenseRows(rows, []).map(item => [item.id, item.amount]),
		[
			["meal", 100],
			["advance", 100]
		]
	);
	assert.deepEqual(
		incomeRows(rows).map(item => item.id),
		["salary"]
	);
});

test("groups sum in TWD, largest first, without floating-point noise", () => {
	const groups = groupRows([row("a", { amount: 0.1, category: "餐飲" }), row("b", { amount: 0.2, category: "餐飲" }), row("c", { amount: 1, category: "交通" })], data, item => item.category ?? "");
	assert.deepEqual(
		groups.map(group => [group.name, group.value]),
		[
			["交通", 1],
			["餐飲", 0.3]
		]
	);
	assert.equal(median([3, 1, 2, 10]), 2.5);
	assert.equal(median([]), undefined);
});

test("merchant names follow the merchant rule even for rows imported before the rule existed", async () => {
	const { merchantName } = await import("../src/analysis.ts");
	const rules = [{ id: "seven", keyword: "統一超商", name: "7-11", category: "餐飲" }];
	const row = (name: string, extra: Partial<Transaction> = {}): Transaction => ({ id: name, name, date: "2026-11-20", account: "ctbc", amount: 50, kind: "expense", status: "done", ...extra });
	assert.equal(merchantName(row("連加*統一超商"), rules), "7-11");
	assert.equal(merchantName(row("簽帳卡", { bankFields: { 註記: "連支＊統一超商" } }), rules), "7-11");
	assert.equal(merchantName(row("全家"), rules), "全家");
});
