import assert from "node:assert/strict";
import { test } from "node:test";
import { recognizeFxTransfers } from "../src/fxTransfers.ts";
import type { Workspace } from "../src/model.ts";
const data = (): Workspace => ({
	accounts: [
		{ id: "bank", name: "銀行", type: "銀行帳戶", currency: "TWD", balance: 1, tone: "blue" },
		{ id: "etherfi", source: "etherfi", name: "ether.fi", type: "電子支付", currency: "USD", balance: 1, tone: "blue" }
	],
	rules: [],
	sources: [],
	runs: [],
	schedule: { enabled: true, time: "05:00" },
	usdTwdRates: [{ date: "2026-11-27", rate: 32.935 }],
	transactions: [
		{ id: "out", name: "轉出", account: "bank", date: "2026-11-29", amount: 33000, kind: "expense", status: "pending", raw: "銀行轉帳" },
		{
			id: "in",
			name: "入金",
			account: "etherfi",
			date: "2026-11-29",
			amount: 1000,
			kind: "transfer",
			status: "pending",
			bankFields: { type: "topup", direction: "in", status: "CLEARED", token: "USDC" }
		}
	]
});
test("suggests a unique same-day FX pair using a preceding published CBC quote without changing amounts", () => {
	const before = data(),
		after = recognizeFxTransfers(before);
	assert.equal(after.flowCases?.length, 1);
	assert.equal(after.flowCases![0].currency, "TWD");
	assert.equal(after.flowCases![0].expectedOut, 33000);
	assert.equal(after.flowCases![0].expectedIn, 1000);
	assert.match(after.flowCases![0].matchReason!, /2026-11-27/);
	assert.deepEqual(
		after.transactions.map(row => row.status),
		["pending", "pending"]
	);
	assert.deepEqual(
		after.transactions.map(row => row.amount),
		[33000, 1000]
	);
	assert.equal(recognizeFxTransfers(after), after);
});
test("rejects ambiguous, absent, stale, future, unrelated and outside-tolerance FX candidates", () => {
	for (const mutate of [
		(d: Workspace) => d.transactions.push({ ...d.transactions[0], id: "another" }),
		(d: Workspace) => (d.usdTwdRates = []),
		(d: Workspace) => (d.usdTwdRates = [{ date: "2026-11-01", rate: 33 }]),
		(d: Workspace) => (d.usdTwdRates = [{ date: "2026-11-30", rate: 33 }]),
		(d: Workspace) => (d.transactions[0].amount = 30000),
		(d: Workspace) => (d.transactions[0].raw = d.transactions[0].name = "商店消費"),
		(d: Workspace) => (d.accounts[0].excludeFromAssets = true),
		(d: Workspace) => (d.transactions[1].bankFields!.type = "cashback")
	]) {
		const before = data();
		mutate(before);
		assert.equal(recognizeFxTransfers(before), before);
	}
});
