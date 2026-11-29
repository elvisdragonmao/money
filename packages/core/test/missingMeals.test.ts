import assert from "node:assert/strict";
import { test } from "node:test";
import { missingMeals } from "../src/missingMeals.ts";
import type { Transaction, Workspace } from "../src/model.ts";

const row = (id: string, extra: Partial<Transaction> = {}): Transaction => ({
	id,
	date: "2026-11-20",
	name: id,
	account: "cash",
	amount: 100,
	kind: "expense",
	status: "done",
	category: "餐飲",
	subcategory: "外食",
	...extra
});
const workspace = (transactions: Transaction[]) => ({ transactions, accounts: [], rules: [], sources: [], runs: [] }) as unknown as Workspace;
const evening = new Date("2026-11-20T15:00:00Z");

test("each missing main meal gets one stable placeholder from the first recorded date", () => {
	const data = workspace([row("lunch", { meal: "午餐" })]);
	const result = missingMeals(data, "2026-11-01", "2026-11-30", evening);
	assert.deepEqual(
		result.map(item => [item.date, item.meal]),
		[
			["2026-11-20", "早餐"],
			["2026-11-20", "晚餐"]
		]
	);
	assert.deepEqual(
		missingMeals(data, "2026-11-20", "2026-11-20", evening).map(item => item.id),
		result.map(item => item.id)
	);
	assert.equal(missingMeals(workspace([]), "2026-01-01", "2026-11-30", evening).length, 0);
});

test("current and future meal windows are not prematurely marked missing", () => {
	const data = workspace([row("other", { category: "交通" })]);
	assert.equal(missingMeals(data, "2026-11-20", "2026-11-30", new Date("2026-11-20T02:59:00Z")).length, 0);
	assert.deepEqual(
		missingMeals(data, "2026-11-20", "2026-11-30", new Date("2026-11-20T03:00:00Z")).map(item => item.meal),
		["早餐"]
	);
	assert.deepEqual(
		missingMeals(data, "2026-11-20", "2026-11-30", new Date("2026-11-20T08:00:00Z")).map(item => item.meal),
		["早餐", "午餐"]
	);
});

test("saved supplements and explicit skipped meals resolve their slots without duplicating old placeholders", () => {
	const data = workspace([
		row("other", { category: "交通" }),
		row("breakfast", { review: "meal", meal: "早餐", amount: 0, status: "pending" }),
		row("lunch", { review: "meal", meal: "午餐", amount: 0, skip: true }),
		row("dinner", { review: "meal", meal: "晚餐" })
	]);
	const result = missingMeals(data, "2026-11-20", "2026-11-20", evening);
	assert.deepEqual(
		result.map(item => item.id),
		["breakfast"]
	);
	assert.equal(result[0].subcategory, "外食");
});

test("inferred real meals cover slots; cancelled and waiting purchases do not", () => {
	const data = workspace([
		row("breakfast", { time: "08:00", autoSubcategory: true }),
		row("cancelledLunch", { meal: "午餐", cancelled: true }),
		row("waitingDinner", { meal: "晚餐", status: "waiting" })
	]);
	assert.deepEqual(
		missingMeals(data, "2026-11-20", "2026-11-20", evening).map(item => item.meal),
		["午餐", "晚餐"]
	);
});
