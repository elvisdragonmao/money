import assert from "node:assert/strict";
import { test } from "node:test";
import { recognizeOwnTransfers } from "../src/ownTransfers.ts";
import { allowedFlowSides, flowBalances, flowsFor, isOutflow } from "../src/fundFlows.ts";
import { withFlowNumbers } from "../src/fundFlows.ts";
import type { Transaction, Workspace } from "../src/model.ts";

function fixture(): Workspace {
	const out: Transaction = {
		id: "out",
		name: "ether.fi 出金",
		account: "ether",
		date: "2026-08-17",
		time: "20:37",
		amount: 1300,
		kind: "transfer",
		status: "pending",
		bankFields: { type: "completed_withdrawal", direction: "out", token: "USDC", currency: "USD", status: "CLEARED", 原始金額: "1300", date: "2026-08-17T12:37:33Z", txHash: "source-hash" }
	};
	const incoming: Transaction = {
		id: "in",
		name: "Polymarket 入金",
		account: "poly",
		date: "2026-08-17",
		time: "20:38",
		amount: 1300,
		kind: "transfer",
		status: "pending",
		investmentAction: "deposit",
		bankFields: { 原始時間: "2026-08-17T12:38:00Z", 鏈上交易: "destination-hash" }
	};
	return {
		accounts: [
			{ id: "ether", name: "ether.fi Cash USD", source: "etherfi", type: "電子支付", currency: "USD", balance: 88, tone: "blue" },
			{ id: "poly", name: "Polymarket", source: "polymarket", type: "投資", currency: "USDC", balance: 100, tone: "purple" }
		],
		transactions: [out, incoming],
		flowCases: [],
		rules: [],
		sources: [],
		runs: [],
		schedule: { enabled: false, time: "05:00" }
	};
}

test("suggests unique USDC funding pairs across USD reporting and investment accounts", () => {
	const data = fixture(),
		next = recognizeOwnTransfers(data);
	assert.equal(next.flowCases!.length, 1);
	const flow = next.flowCases![0];
	assert.equal(flow.currency, "USD");
	assert.equal(flow.targetCurrency, "USDC");
	assert.equal(flow.expectedIn, 1300);
	assert.equal(flow.expectedOut, 1300);
	assert.match(flow.matchReason!, /原始 token 為 USDC/);
	assert.match(flow.matchReason!, /需核對/);
	for (let i = 0; i < 2; i++) {
		const { flowLink, review, ...source } = next.transactions[i];
		assert.deepEqual(source, data.transactions[i]);
		assert.equal(flowLink?.id, flow.id);
		assert.equal(review, "transfer");
	}
	assert.equal(isOutflow(next.transactions[0]), true);
	assert.equal(isOutflow(next.transactions[1]), false);
	assert.deepEqual(
		allowedFlowSides(next.transactions[0], flow, next).map(s => s.side),
		["out"]
	);
	assert.deepEqual(
		allowedFlowSides(next.transactions[1], flow, next).map(s => s.side),
		["in"]
	);
	assert.deepEqual(recognizeOwnTransfers(next), next);
	const numbered = withFlowNumbers(next);
	assert.equal(numbered.flowCases![0].number, 1);
	assert.equal(flowsFor(numbered).length, 1);
	const confirmed = { ...next, transactions: next.transactions.map(row => ({ ...row, status: "done" as const })) };
	assert.deepEqual(flowBalances(confirmed, [flow]).get(flow.id), { out: 1300, in: 1300, receive: 0, purchase: 0 });
});

test("does not conflate USDT, unknown tokens, fees, trades or ambiguous nearby deposits", () => {
	const scenarios: Array<(data: Workspace) => void> = [
		data => {
			data.transactions[0].bankFields!.token = "USDT";
		},
		data => {
			delete data.transactions[0].bankFields!.token;
		},
		data => {
			data.transactions[1].amount = 1299.99;
		},
		data => {
			data.transactions[0].bankFields!.原始金額 = "1300.001";
		},
		data => {
			data.transactions[1].investmentAction = "buy";
		},
		data => {
			data.transactions[1].bankFields!.原始時間 = "2026-08-17T13:38:00Z";
		},
		data => {
			data.transactions.push({ ...data.transactions[1], id: "duplicate-candidate" });
		},
		data => {
			data.transactions[0].unlinkedFlow = true;
		},
		data => {
			data.transactions[1].status = "done";
		},
		data => {
			data.transactions[0].fundingDraft = { id: "manual-case", enabled: true, mode: "new", person: "friend", merchant: "purpose", expected: "1300", flowId: "", originalKind: "transfer" };
		}
	];
	for (const change of scenarios) {
		const data = fixture();
		change(data);
		assert.deepEqual(recognizeOwnTransfers(data).transactions, data.transactions);
		assert.equal(recognizeOwnTransfers(data).flowCases!.length, 0);
	}
});

test("matches reverse USDC funding and retains six-decimal native amounts", () => {
	const data = fixture();
	data.transactions[0].bankFields!.type = "topup";
	data.transactions[0].bankFields!.direction = "in";
	data.transactions[0].bankFields!.原始金額 = "12.345678";
	data.transactions[0].amount = 12.345678;
	data.transactions[1].investmentAction = "withdrawal";
	data.transactions[1].amount = 12.345678;
	const next = recognizeOwnTransfers(data);
	assert.equal(next.flowCases!.length, 1);
	const flow = next.flowCases![0];
	assert.equal(flow.fromAccount, "poly");
	assert.equal(flow.toAccount, "ether");
	assert.equal(flow.expectedIn, 12.345678);
	assert.equal(flow.expectedOut, 12.345678);
	assert.deepEqual(
		allowedFlowSides(next.transactions[0], flow, next).map(s => s.side),
		["in"]
	);
	assert.deepEqual(
		allowedFlowSides(next.transactions[1], flow, next).map(s => s.side),
		["out"]
	);
});
