import assert from "node:assert/strict";
import { test } from "node:test";
import { accountLabel, balanceFor, tidyAmount, totals, transferLegs, type Account, type Transaction } from "../src/model.ts";

test("sums of amounts carry no floating-point noise but keep sub-cent precision", () => {
	assert.equal(tidyAmount(0.1 + 0.2), 0.3);
	assert.equal(tidyAmount(0.000123 + 0.000456), 0.000579);
	assert.equal(Object.is(tidyAmount(-0), 0), true);
	const account: Account = { id: "usd", name: "USD", type: "電子支付", currency: "USD", balance: 0.1, tone: "blue" };
	const row = (id: string, amount: number): Transaction => ({ id, name: id, date: "2026-11-20", account: "usd", amount, kind: "income", status: "done", manual: true });
	assert.equal(balanceFor(account, [row("a", 0.2), row("b", 0.7)]), 1);
	assert.equal(totals([row("a", 0.1), row("b", 0.2)], [{ ...account, currency: "TWD" }], []).income, 0.3);
});

test("the actual basis counts unreviewed booked rows but not pending card authorizations", async () => {
	const { cashFlow } = await import("../src/model.ts");
	const accounts: Account[] = [{ id: "bank", name: "銀行", type: "銀行帳戶", currency: "TWD", balance: 0, tone: "blue" }];
	const row = (id: string, status: Transaction["status"], kind: Transaction["kind"], amount: number): Transaction => ({ id, name: id, date: "2026-11-20", account: "bank", amount, kind, status });
	const rows = [row("salary", "pending", "income", 1000), row("lunch", "done", "expense", 100), row("auth", "waiting", "expense", 50)];
	assert.deepEqual(totals(rows, accounts, []), { income: 0, expense: 100, net: -100 });
	assert.deepEqual(totals(rows, accounts, [], "actual"), { income: 1000, expense: 100, net: 900 });
	assert.equal(cashFlow(rows, accounts, "actual"), 900);
});

test("a cash deposit moves money from cash into the bank, a withdrawal the other way", () => {
	const base = { name: "現金", date: "2026-11-21", account: "ctbc", amount: 22200, status: "done" as const, peer: { account: "cash", amount: 22200, date: "2026-11-21" } };
	const deposit: Transaction = { ...base, id: "in", kind: "income" };
	const withdrawal: Transaction = { ...base, id: "out", kind: "expense" };
	assert.deepEqual(transferLegs(deposit), { from: { account: "cash", amount: 22200 }, to: { account: "ctbc", amount: 22200 } });
	assert.deepEqual(transferLegs(withdrawal), { from: { account: "ctbc", amount: 22200 }, to: { account: "cash", amount: 22200 } });
	assert.equal(transferLegs({ ...deposit, peer: undefined }), undefined);
});

test("account labels name the bank only when the account name leaves it out", () => {
	const sources = [
		{ id: "chinatrust", name: "中國信託" },
		{ id: "taishin", name: "台新 Richart" }
	];
	const account = (name: string, source?: string): Account => ({ id: name, name, type: "銀行帳戶", currency: "TWD", balance: 0, tone: "blue", source });
	assert.equal(accountLabel(account("活期存款 · 0468", "chinatrust"), sources), "中國信託 活期存款 · 0468");
	assert.equal(accountLabel(account("台新 Richart 臺幣帳戶", "taishin"), sources), "台新 Richart 臺幣帳戶");
	assert.equal(accountLabel(account("隨身現金"), sources), "隨身現金");
});

test("cancelled transactions stay visible as evidence but do not count as income, expense, cash or meals", async () => {
	const { transactionSchema, transactionStatus, cashFlow } = await import("../src/model.ts");
	const { incomeRows, expenseRows } = await import("../src/analysis.ts");
	const { mealCandidate } = await import("../src/meals.ts");
	const account: Account = { id: "cash", name: "cash", type: "現金", currency: "USD", balance: 50, tone: "blue" };
	const expense: Transaction = transactionSchema.parse({
		id: "cancelled",
		name: "$100 FOR EVERYTHING.",
		date: "2026-02-28",
		time: "12:00",
		amount: 100,
		account: "cash",
		kind: "expense",
		status: "done",
		manual: true,
		cancelled: true,
		category: "餐飲",
		raw: "來源標示已完成，使用者確認已取消"
	});
	const income = { ...expense, id: "credit", kind: "income" as const };
	assert.equal(transactionStatus(expense), "已取消");
	assert.equal(balanceFor(account, [expense, income]), 50);
	assert.deepEqual(totals([expense, income], [account], [], "actual"), { income: 0, expense: 0, net: 0 });
	assert.deepEqual(totals([expense, income], [account], [], "reviewed"), { income: 0, expense: 0, net: 0 });
	assert.equal(cashFlow([expense, income], [account], "actual"), 0);
	assert.deepEqual(incomeRows([income]), []);
	assert.deepEqual(expenseRows([expense], []), []);
	assert.equal(mealCandidate(expense), false);
	assert.match(expense.raw!, /來源標示已完成/);
});
