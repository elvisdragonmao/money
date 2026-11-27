import assert from "node:assert/strict";
import { test } from "node:test";
import { balanceFor, tidyAmount, totals, transferLegs, type Account, type Transaction } from "../src/model.ts";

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
