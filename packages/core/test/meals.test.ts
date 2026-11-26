import assert from "node:assert/strict";
import { test } from "node:test";
import { inferDayMeals, mealCalendar, withInferredMeals } from "../src/meals.ts";
import type { Transaction, Workspace } from "../src/model.ts";

const meal = (id: string, time: string | undefined, extra: Partial<Transaction> = {}): Transaction => ({
	id,
	name: id,
	date: "2026-11-20",
	time,
	account: "cash",
	amount: 100,
	kind: "expense",
	status: "pending",
	category: "餐飲",
	...extra
});
const meals = (rows: Transaction[]) => Object.fromEntries(inferDayMeals(rows));

test("meals follow the day's order: a first meal at 11:00 is lunch and the next at 16:00 is dinner", () => {
	assert.deepEqual(meals([meal("a", "11:00"), meal("b", "16:00")]), { a: "午餐", b: "晚餐" });
	assert.deepEqual(meals([meal("a", "08:10"), meal("b", "12:30"), meal("c", "19:00")]), { a: "早餐", b: "午餐", c: "晚餐" });
	assert.deepEqual(meals([meal("late", "23:30"), meal("dinner", "18:00")]), { dinner: "晚餐", late: "宵夜" });
});

test("a purchase between meals is a snack, and purchases within an hour are one meal", () => {
	assert.deepEqual(meals([meal("a", "11:00"), meal("b", "14:00"), meal("c", "18:00")]), { a: "午餐", b: "點心", c: "晚餐" });
	assert.deepEqual(meals([meal("lunch", "12:00"), meal("drink", "12:40"), meal("dinner", "18:30")]), { lunch: "午餐", drink: "午餐", dinner: "晚餐" });
});

test("after-midnight purchases are the previous night's 宵夜 and do not use up the day's meals", () => {
	assert.deepEqual(meals([meal("night", "01:30"), meal("first", "12:00")]), { night: "宵夜", first: "午餐" });
});

test("meals chosen by hand stay and shape the rest; drinks and rows without a time are left alone", () => {
	const rows = [meal("fixed", "17:00", { meal: "晚餐", subcategory: "晚餐" }), meal("auto", "12:00"), meal("drink", "13:00", { subcategory: "飲料" }), meal("untimed", undefined)];
	assert.deepEqual(meals(rows), { auto: "午餐" });
	assert.deepEqual(meals([meal("fixedLunch", "09:30", { meal: "午餐", subcategory: "午餐" }), meal("auto", "13:00")]), { auto: "點心" });
});

test("applying inferred meals marks rows automatic, is idempotent and leaves other rows untouched", () => {
	const data = {
		transactions: [meal("a", "11:00"), meal("b", "16:00"), meal("other", "12:00", { category: "交通" })],
		accounts: [],
		sources: [],
		runs: [],
		rules: [],
		schedule: { enabled: true, time: "05:00" }
	} as Workspace;
	const once = withInferredMeals(data);
	assert.deepEqual(
		once.transactions.map(row => [row.id, row.meal, row.subcategory, row.autoSubcategory]),
		[
			["a", "午餐", "午餐", true],
			["b", "晚餐", "晚餐", true],
			["other", undefined, undefined, undefined]
		]
	);
	assert.equal(withInferredMeals(once), once);
	const calendar = mealCalendar({ ...once, transactions: [...once.transactions, meal("untimed", undefined)] }, "2026-11-19", "2026-11-20");
	assert.deepEqual(
		calendar[1].unplaced.map(row => row.id),
		["untimed"]
	);
	assert.deepEqual(
		calendar.map(day => [day.date, day.recorded, day.slots.早餐.length, day.slots.午餐.length, day.slots.晚餐.length]),
		[
			["2026-11-19", false, 0, 0, 0],
			["2026-11-20", true, 0, 1, 1]
		]
	);
});
