import assert from "node:assert/strict";
import { test } from "node:test";
import { balanceFor, tidyAmount, totals, type Account, type Transaction } from "../src/model.ts";

test("sums of amounts carry no floating-point noise but keep sub-cent precision", () => {
	assert.equal(tidyAmount(0.1 + 0.2), 0.3);
	assert.equal(tidyAmount(0.000123 + 0.000456), 0.000579);
	assert.equal(Object.is(tidyAmount(-0), 0), true);
	const account: Account = { id: "usd", name: "USD", type: "電子支付", currency: "USD", balance: 0.1, tone: "blue" };
	const row = (id: string, amount: number): Transaction => ({ id, name: id, date: "2026-11-20", account: "usd", amount, kind: "income", status: "done", manual: true });
	assert.equal(balanceFor(account, [row("a", 0.2), row("b", 0.7)]), 1);
	assert.equal(totals([row("a", 0.1), row("b", 0.2)], [{ ...account, currency: "TWD" }], []).income, 0.3);
});
