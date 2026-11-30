import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmTransferFlow, transferConfirmationRows } from "../src/transferConfirmation.ts";
import type { Workspace } from "../src/model.ts";
const data = (): Workspace => ({
	accounts: [],
	rules: [],
	sources: [],
	runs: [],
	schedule: { enabled: true, time: "05:00" },
	flowCases: [{ id: "f", name: "ether.fi → Polymarket", kind: "transfer", currency: "USD", targetCurrency: "USDC", from: "ether.fi", to: "Polymarket", expectedOut: 100, expectedIn: 100 }],
	transactions: [
		{ id: "out", name: "出金", account: "e", date: "2026-11-30", amount: 100, kind: "transfer", status: "pending", flowLink: { id: "f", side: "out" } },
		{ id: "in", name: "入金", account: "p", date: "2026-11-30", amount: 100, kind: "transfer", status: "pending", flowLink: { id: "f", side: "in" } }
	]
});
test("approves both separately imported transfer legs atomically and leaves other flows untouched", () => {
	const before = data(),
		after = confirmTransferFlow(before, "f");
	assert.deepEqual(
		after.transactions.map(row => row.status),
		["done", "done"]
	);
	assert.equal(before.transactions[0].status, "pending");
	assert.equal(confirmTransferFlow(after, "f"), after);
});
test("does not approve an incomplete, cancelled or provisional pair", () => {
	for (const extra of [{ status: "waiting" as const }, { cancelled: true }, { amount: 50 }]) {
		const before = data();
		Object.assign(before.transactions[1], extra);
		assert.equal(transferConfirmationRows(before, "f").length, 0);
		assert.equal(confirmTransferFlow(before, "f"), before);
	}
});
