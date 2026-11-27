import assert from "node:assert/strict";
import { test } from "node:test";
import { bulkEdit } from "../src/bulkEdit.ts";
import type { Transaction, Workspace } from "../src/model.ts";

const row = (id: string, extra: Partial<Transaction> = {}): Transaction => ({
	id,
	name: "連加*統一超商",
	date: "2026-11-20",
	account: "ctbc",
	amount: 50,
	kind: "expense",
	status: "done",
	category: "餐飲",
	...extra
});
const ledger = (transactions: Transaction[]) => ({ transactions, accounts: [], sources: [], runs: [], rules: [], schedule: { enabled: true, time: "05:00" } }) as Workspace;
const byId = (data: Workspace) => Object.fromEntries(data.transactions.map(item => [item.id, item]));

test("renames only the chosen rows and reports how many changed", () => {
	const data = ledger([row("a"), row("b"), row("c", { name: "7-11" }), row("other")]);
	const result = bulkEdit(data, new Set(["a", "b", "c"]), { name: " 7-11 " });
	assert.equal(result.changed, 2);
	assert.deepEqual(
		result.data.transactions.map(item => item.name),
		["7-11", "7-11", "7-11", "連加*統一超商"]
	);
	assert.equal(bulkEdit(data, new Set(), { name: "7-11" }).data, data);
});

test("a new category keeps a subcategory that exists there and clears one that does not", () => {
	const data = ledger([row("lunch", { subcategory: "午餐", meal: "午餐", autoSubcategory: true }), row("drink", { category: "購物", subcategory: "飲料" })]);
	const moved = byId(bulkEdit(data, new Set(["lunch", "drink"]), { category: "餐飲" }).data);
	assert.deepEqual([moved.lunch.category, moved.lunch.subcategory, moved.lunch.meal, moved.lunch.autoSubcategory], ["餐飲", "午餐", "午餐", true]);
	assert.deepEqual([moved.drink.category, moved.drink.subcategory], ["餐飲", "飲料"]);
	const elsewhere = byId(bulkEdit(data, new Set(["lunch"]), { category: "交通" }).data);
	assert.deepEqual([elsewhere.lunch.category, elsewhere.lunch.subcategory, elsewhere.lunch.meal, elsewhere.lunch.autoSubcategory], ["交通", undefined, undefined, undefined]);
});

test("a chosen subcategory is set by hand, a cleared one is removed, and transfers keep their category", () => {
	const data = ledger([
		row("a", { subcategory: "午餐", meal: "午餐", autoSubcategory: true }),
		row("move", { kind: "transfer", category: undefined, peer: { account: "cash", amount: 50, date: "2026-11-20" } })
	]);
	const dinner = byId(bulkEdit(data, new Set(["a", "move"]), { subcategory: "晚餐", name: "超商" }).data);
	assert.deepEqual([dinner.a.subcategory, dinner.a.meal, dinner.a.autoSubcategory], ["晚餐", "晚餐", false]);
	assert.deepEqual([dinner.move.name, dinner.move.category, dinner.move.subcategory], ["超商", undefined, undefined]);
	const cleared = byId(bulkEdit(data, new Set(["a"]), { subcategory: null }).data);
	assert.deepEqual([cleared.a.subcategory, cleared.a.meal, cleared.a.autoSubcategory], [undefined, undefined, undefined]);
	assert.throws(() => bulkEdit(data, new Set(["a"]), { category: "不存在" }), /沒有「不存在」/);
	assert.throws(() => bulkEdit(data, new Set(["a"]), { subcategory: "不存在" }), /沒有「不存在」這個子分類/);
});
