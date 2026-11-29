// PayPal, Wise, ether.fi and Polymarket readers.
import { cathayQueryRanges, syncRangeSchema } from "@em-money/core/syncRange";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { bankIds } from "../src/sources/registry.ts";
import { bankStatement } from "../src/sync/statement.ts";
import { emptyWorkspace } from "../src/workspace/bootstrap.ts";
import { importStatement } from "../src/sync/importStatement.ts";
import { preserveSyncedData } from "../src/workspace/merge.ts";
import { openVault, parseCredentials } from "../src/storage/vault.ts";
import { parseDepositTable } from "../src/sources/browser/depositTables.ts";
import { createSyncJobs } from "../src/sync/jobs.ts";

function polyActivity(type: string, amount: number, extra: Record<string, unknown> = {}) {
	return {
		type,
		usdc_size: amount,
		size: amount,
		timestamp: 1778736284,
		transaction_hash: "fixture-hash",
		token_id: "token-1",
		condition_id: "condition-1",
		side: "",
		price: 0,
		title: "Fixture market",
		outcome: "No",
		...extra
	};
}
function polymarketFixture(batches: Record<string, unknown>[][], options: { onActivity?: (url: URL) => void; brokenCursor?: boolean; rpcFail?: boolean; open?: Record<string, unknown>[] } = {}) {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(String(input));
		const response = (data: unknown) => new Response(JSON.stringify(data));
		if (init?.method === "POST") {
			const rpc = JSON.parse(String(init.body));
			if (options.rpcFail) return response({ error: { code: -1, message: "Fixture unavailable" } });
			const result = rpc.method === "eth_chainId" ? "0x89" : rpc.method === "eth_blockNumber" ? "0x12345" : rpc.params[0].to.toLowerCase().startsWith("0xc011") ? "0x5d6fc0" : "0x0";
			return response({ jsonrpc: "2.0", id: 1, result });
		}
		const page = (rows: unknown[], has_more = false, next_cursor: string | null = null) => response({ data: rows, pagination: { has_more, next_cursor } });
		if (url.pathname === "/v2/activity") {
			options.onActivity?.(url);
			const index = Number(url.searchParams.get("cursor")?.split("-")[1] ?? 0);
			return page(batches[index] ?? [], options.brokenCursor || index < batches.length - 1, options.brokenCursor ? null : index < batches.length - 1 ? `page-${index + 1}` : null);
		}
		if (url.pathname === "/v2/trades") return page(batches.flat().filter(row => row.type === "TRADE"));
		if (url.pathname === "/v2/positions")
			return page(
				url.searchParams.get("status") === "OPEN"
					? (options.open ?? [
							{
								token_id: "position-fixture",
								condition_id: "condition-1",
								current_size: 200,
								avg_price: 0.485,
								entry_cost_usdc: 97,
								current_price: 0.500617,
								current_value: 100.1234,
								realized_pnl: 0,
								unrealized_pnl: 3.1234,
								status: "OPEN",
								redeemable: false,
								title: "Fixture market",
								outcome: "No",
								last_event_at: 1778736284
							}
						])
					: []
			);
		if (url.pathname === "/v2/positions/combos" || url.pathname === "/v2/activity/combos") return page([]);
		if (url.pathname === "/v2/value") return response({ data: { proxy_wallet: url.searchParams.get("user"), value: 100.1234 } });
		if (url.pathname === "/v2/user-stats") return response({ data: { all_time_pnl: { timestamp: 1778736284, realized_pnl: 0, yield_income: 1.123456 } } });
		throw Error("Unexpected fixture path " + url.pathname);
	}) as typeof fetch;
}

test("requests all Polymarket activity and portfolio pages and rejects incomplete cursors", async () => {
	const { readPolymarket } = await import("../src/sources/polymarket.ts");
	const saved = globalThis.fetch;
	const requests: URL[] = [];
	const address = "0x" + "1".repeat(40);
	try {
		globalThis.fetch = polymarketFixture([[polyActivity("DEPOSIT", 12.34)], [polyActivity("YIELD", 0.123456, { transaction_hash: "second" })]], { onActivity: url => requests.push(url) });
		const result = await readPolymarket(address);
		assert.ok("statement" in result);
		if (!("statement" in result)) throw Error("Polymarket fixture did not produce a statement");
		assert.equal(requests[0].searchParams.get("start"), "1");
		assert.equal(requests[0].searchParams.get("exclude_deposits_withdrawals"), "false");
		assert.ok(requests[0].searchParams.get("type")?.includes("TRADE"));
		assert.ok(requests[0].searchParams.get("type")?.includes("TIP"));
		assert.equal(requests[1].searchParams.get("cursor"), "page-1");
		assert.equal(result.statement.transactions.length, 2);
		assert.equal(result.statement.accounts[0].investment?.cash, 6.123456);
		globalThis.fetch = polymarketFixture([[polyActivity("DEPOSIT", 12.34)]], { brokenCursor: true });
		const incomplete = await readPolymarket(address);
		assert.ok("status" in incomplete && incomplete.status === "error");
	} finally {
		globalThis.fetch = saved;
	}
});

test("reads Wise transfer exports with account-side fees and original notes", async () => {
	const { parseReport } = await import("../src/sources/reports/digitalReports.ts");
	const csv =
		"ID,Status,Direction,Created on,Source fee amount,Source fee currency,Target fee amount,Target fee currency,Source name,Source amount (after fees),Source currency,Target name,Target amount (after fees),Target currency,Reference,Note\ntransfer-out,COMPLETED,OUT,2026-06-07 02:34:58,1.13,USD,0,USD,Me,563.87,USD,Friend,563.87,USD,Invoice A,Website\ntransfer-in,COMPLETED,IN,2026-06-06 19:42:06,0,EUR,2.5,USD,Client,500,EUR,Me,560,USD,Invoice B,Final payment";
	const result = parseReport("wise", csv);
	assert.deepEqual(
		result.transactions.map(row => [row.account, row.amountMinor]),
		[
			["USD", -56500],
			["USD", 56000]
		]
	);
	assert.equal(result.transactions[0].memo, "Friend · Invoice A · Website");
	assert.equal(result.transactions[1].memo, "Client · Invoice B · Final payment");
	assert.equal(result.transactions[0].bankFields?.["source fee amount"], "1.13");
});

test("reads every ether.fi MCP page and preserves refunds, notes and Taiwan dates", async () => {
	const { readEtherfiTransactions } = await import("../src/sources/etherfi/transactions.ts");
	const requests: Record<string, unknown>[] = [];
	const base = {
		date: "2026-11-24T22:30:00Z",
		type: "rain_transaction",
		direction: "out",
		amount: "10.00",
		currency: "USD",
		status: "CLEARED",
		merchant: "Merchant",
		localAmount: "320",
		localCurrency: "TWD"
	};
	const pages = [
		{
			accountLabel: "Personal account",
			transactions: [
				{ ...base, id: "purchase" },
				{ ...base, id: "pending", status: "PENDING" }
			],
			returned: 2,
			nextPage: 2,
			incomplete: false
		},
		{
			accountLabel: "Personal account",
			transactions: [
				{ ...base, id: "refund", amount: "-4.50" },
				{ ...base, id: "funding", type: "due_on_ramp", direction: "in", amount: "100", currency: "usd", date: "2026-08-13T19:15:07.727" }
			],
			returned: 2,
			nextPage: null,
			incomplete: false
		}
	];
	const result = await readEtherfiTransactions(async args => {
		requests.push(args);
		return { structuredContent: pages[Number(args.page) - 1] };
	});
	assert.equal(requests.length, 2);
	assert.equal(requests[0].from, "1970-01-01T00:00:00Z");
	assert.equal(result.transactions.length, 3);
	assert.equal(result.transactions[0].date, "2026-11-25");
	assert.equal(result.transactions[0].time, "06:30");
	assert.equal(result.transactions[1].amountMinor, 450);
	assert.equal(result.transactions[1].memo, "退款 · Merchant");
	assert.equal(result.transactions[2].kind, "transfer");
	assert.equal(result.transactions[2].date, "2026-08-13");
	assert.equal(result.transactions[2].bankFields?.["時區"], "來源未提供時區，保留原日期時間");
	assert.equal(result.transactions[0].bankFields?.localAmount, "320");
	const imported = importStatement(emptyWorkspace(), "etherfi", result);
	const duplicate = importStatement(imported.data, "etherfi", result);
	assert.equal(duplicate.added, 0);
	assert.equal(duplicate.duplicates, 3);
	const scoped: Record<string, unknown>[] = [];
	await readEtherfiTransactions(
		async args => {
			scoped.push(args);
			return { structuredContent: { accountLabel: "Personal account", transactions: [], returned: 0, nextPage: null, incomplete: false } };
		},
		{ mode: "custom", start: "2026-04-01", end: "2026-04-30" }
	);
	assert.equal(scoped[0].from, "2026-04-01T00:00:00+08:00");
	assert.equal(scoped[0].to, "2026-04-30T23:59:59.999+08:00");
	await assert.rejects(
		readEtherfiTransactions(async () => ({ structuredContent: { ...pages[0], incomplete: true } })),
		/不完整/
	);
	await assert.rejects(
		readEtherfiTransactions(async () => ({ structuredContent: { ...pages[0], nextPage: 1 } })),
		/分頁未完成/
	);
});

test("preserves a real sub-cent funding record while rejecting unexplained zero amounts", async () => {
	const { readEtherfiTransactions } = await import("../src/sources/etherfi/transactions.ts");
	const result = await readEtherfiTransactions(async () => ({
		structuredContent: {
			accountLabel: "Cash",
			transactions: [{ id: "dust-deposit", date: "2026-04-14T02:01:07Z", type: "topup", direction: "in", amount: "0.000113", currency: "USD", status: "CLEARED" }],
			returned: 1,
			nextPage: null,
			incomplete: false
		}
	}));
	assert.equal(result.transactions.length, 1);
	assert.equal(result.transactions[0].amountMinor, 0);
	assert.equal(result.transactions[0].bankFields?.["原始金額"], "0.000113");
	assert.equal(importStatement(emptyWorkspace(), "etherfi", result).added, 1);
	assert.throws(() => bankStatement({ accounts: [{ key: "USD", name: "Cash", currency: "USD" }], transactions: [{ account: "USD", date: "2026-04-14", amountMinor: 0, memo: "unverified zero" }] }));
});

test("reads PayPal net amounts, funding transfers, notes and stable transaction IDs", async () => {
	const { parsePaypalReport } = await import("../src/sources/reports/paypal.ts");
	const csv =
		"日期,時間,名稱,類型,狀態,幣別,總額,費用,淨額,交易 ID,商品標題,附註,餘額\n2026/10/23,12:30:10,Example Shop,預先核准付款帳單用戶付款,已完成,USD,-46.58,0,-46.58,purchase-1,午餐,朋友聚餐,-46.58\n2026/10/23,12:30:10,,一般卡片存款,已完成,USD,46.58,0,46.58,funding-1,,,0.00\n2026/10/24,09:00:00,Client,一般付款,已完成,USD,100,-3,97,payment-1,Website,Final payment,97\n2026/10/25,09:00:00,Shop,付款,待處理,USD,-5,0,-5,pending-1,,,92";
	const result = parsePaypalReport(csv)!;
	assert.deepEqual(
		result.transactions.map(tx => [tx.id, tx.amountMinor, tx.kind]),
		[
			["purchase-1", -4658, undefined],
			["funding-1", 4658, "transfer"],
			["payment-1", 9700, undefined]
		]
	);
	assert.equal(result.transactions[0].memo, "Example Shop · 午餐 · 朋友聚餐");
	assert.equal(result.transactions[0].bankFields?.["交易 id"], "purchase-1");
	assert.equal(result.accounts[0].balanceMinor, 9700);
	const first = importStatement(emptyWorkspace(), "paypal", result);
	const second = importStatement(first.data, "paypal", result);
	assert.equal(second.added, 0);
	assert.equal(second.duplicates, 3);
	assert.throws(() => parsePaypalReport(csv.replace("已完成", "unknown-state")), /交易狀態/);
	assert.throws(() => parsePaypalReport(csv.replace("交易 ID", "missing")), /必要欄位/);
	assert.equal(parsePaypalReport(csv.split("\n")[0] + "\n"), undefined);
});

test("limits PayPal reports to its accepted seven-year window and twelve-month spans", async () => {
	const { paypalQueryRanges } = await import("../src/sources/reports/paypal.ts");
	const spans = paypalQueryRanges({ mode: "all" }, new Date("2026-11-26T04:00:00Z"));
	assert.equal(spans[0].start, "2019-11-27");
	assert.equal(spans.at(-1)?.end, "2026-11-26");
	assert.equal(spans.length, 8);
	for (let i = 0; i < spans.length; i++) {
		assert.equal(spans[i].start.slice(0, 4), spans[i].end.slice(0, 4));
		if (i) {
			const next = new Date(spans[i - 1].end + "T00:00:00Z");
			next.setUTCDate(next.getUTCDate() + 1);
			assert.equal(spans[i].start, next.toISOString().slice(0, 10));
		}
	}
	assert.throws(() => paypalQueryRanges({ mode: "custom", start: "2019-01-01", end: "2019-02-01" }, new Date("2026-11-26T04:00:00Z")), /超出範圍/);
});

test("preserves PayPal EUR and JPY, retains cancelled funding and identifies card withdrawals", async () => {
	const { parsePaypalReport } = await import("../src/sources/reports/paypal.ts");
	const { money } = await import("@em-money/core/model");
	const result = parsePaypalReport(
		"日期,時間,名稱,類型,狀態,幣別,淨額,交易 ID,餘額\n2026/02/06,21:00:07,Shop,付款,已完成,EUR,-19.19,eur-1,-19.19\n2026/02/06,21:00:07,,一般貨幣轉換,已完成,EUR,19.19,fx-1,0\n2026/03/01,09:00:00,Shop,付款,已完成,JPY,-300,jpy-1,0\n2026/06/01,12:00:00,,一般卡片提領,已完成,USD,-5,withdrawal-1,0\n2026/06/07,14:45:03,,一般卡片存款,被拒絕,USD,9.70,refused-1,0"
	)!;
	assert.deepEqual(
		result.transactions.map(row => [row.account, row.amountMinor, row.kind]),
		[
			["EUR", -1919, undefined],
			["EUR", 1919, "transfer"],
			["JPY", -30000, undefined],
			["USD", -500, "transfer"],
			["USD", 970, "transfer"]
		]
	);
	assert.equal(result.transactions.at(-1)?.cancelled, true);
	assert.equal(money(300, "JPY"), "JP¥ 300");
	assert.equal(money(19.19, "EUR"), "€ 19.19");
});

test("merges PayPal status updates by native ID without moving the original payment date", async () => {
	const { parsePaypalReport } = await import("../src/sources/reports/paypal.ts");
	const header = "日期,時間,名稱,類型,狀態,幣別,淨額,交易 ID,餘額\n";
	const original = "2026/05/30,20:00:00,Shop,付款,已完成,USD,-5,same-id,0";
	const reversed = "2026/06/01,23:36:00,Shop,付款,已撤銷,USD,-5,same-id,0";
	const first = parsePaypalReport(header + original + "\n" + reversed)!;
	const second = parsePaypalReport(header + reversed + "\n" + original)!;
	assert.deepEqual(first.transactions, second.transactions);
	assert.equal(first.transactions.length, 1);
	assert.equal(first.transactions[0].date, "2026-05-30");
	assert.equal(first.transactions[0].bankFields?.["狀態更新日期"], "2026-06-01");
	assert.equal(first.transactions[0].bankFields?.["狀態"], "已撤銷");
	const initial = importStatement(emptyWorkspace(), "paypal", first);
	assert.equal(importStatement(initial.data, "paypal", second).duplicates, 1);
	assert.throws(() => parsePaypalReport(header + original + "\n" + reversed.replace("USD,-5", "USD,-6")), /金額或類型不一致/);
});

test("keeps all Polymarket fills, exact amounts, cash and original market details", async () => {
	const { readPolymarket } = await import("../src/sources/polymarket.ts");
	const saved = globalThis.fetch;
	const address = "0x" + "1".repeat(40);
	const buy = polyActivity("TRADE", 6.119989, { side: "BUY", size: 6.652162, price: 0.92 });
	try {
		globalThis.fetch = polymarketFixture([[polyActivity("DEPOSIT", 10), buy, buy, { ...buy, token_id: "token-2" }, polyActivity("YIELD", 0.000113), polyActivity("SPLIT", 0)]]);
		const result = await readPolymarket(address);
		assert.ok("statement" in result);
		if (!("statement" in result)) throw Error("Polymarket fixture did not produce a statement");
		const rows = result.statement.transactions;
		assert.equal(rows.length, 6);
		assert.equal(new Set(rows.map(row => row.id)).size, 6);
		assert.equal(rows[1].kind, "transfer");
		assert.equal(rows[1].investmentAction, "buy");
		assert.equal(rows[1].amountExact, -6.119989);
		assert.equal(rows[1].bankFields?.["市場"], "Fixture market");
		assert.equal(rows[4].kind, "income");
		assert.equal(rows[4].amountExact, 0.000113);
		assert.equal(rows[5].amountExact, 0);
		const first = importStatement(emptyWorkspace(), "polymarket", result.statement);
		assert.equal(first.added, 6);
		assert.equal(first.data.transactions[1].amount, 6.119989);
		assert.equal(first.data.transactions[4].amount, 0.000113);
		assert.equal(first.data.accounts.find(a => a.source === "polymarket")?.balance, 106.246856);
		assert.equal(importStatement(first.data, "polymarket", result.statement).duplicates, 6);
		globalThis.fetch = polymarketFixture([[polyActivity("UNRECOGNIZED_TYPE", 1)]]);
		const unknown = await readPolymarket(address);
		assert.ok("status" in unknown && unknown.status === "error");
		globalThis.fetch = polymarketFixture([[polyActivity("YIELD", 1)]], { rpcFail: true });
		const missingBalance = await readPolymarket(address);
		assert.ok("status" in missingBalance && missingBalance.status === "error");
	} finally {
		globalThis.fetch = saved;
	}
});

test("does not label unknown investment assets as zero and uses the served unrealized PnL", async () => {
	const { assetSummary } = await import("@em-money/core/model");
	const data = emptyWorkspace();
	data.accounts.push({ id: "fixture-investment", name: "Investment", type: "投資", currency: "USDC", balance: 0, balanceKnown: false, tone: "blue" });
	assert.equal(assetSummary(data).investmentKnown, false);
	const updated = importStatement(
		data,
		"polymarket",
		bankStatement({
			accounts: [
				{
					key: "one",
					name: "Portfolio",
					currency: "USDC",
					type: "投資",
					balanceMinor: 10625,
					balanceExact: 106.246856,
					investment: { at: "2026-11-26T00:00:00Z", cash: 6.123456, holdingsValue: 100.1234, unrealizedPnl: 3.1, block: "0x12345", cashTokens: [], positions: [], activityCount: 0 }
				}
			],
			transactions: []
		})
	).data;
	assert.ok(Math.abs(assetSummary(updated).gains - 3.1 * 32.96) < 0.000001);
});

test("routes recognized investment activity to audit without inventing another bank account", async () => {
	const { recognitionGaps, reviewGroup } = await import("../../web/src/features/review/reviewQueue.ts");
	const row = {
		id: "fixture-buy",
		account: "fixture-account",
		name: "Buy",
		date: "2026-11-26",
		amount: 6.119989,
		kind: "transfer" as const,
		status: "pending" as const,
		investmentAction: "buy" as const
	};
	assert.deepEqual(recognitionGaps(row, []), []);
	assert.equal(reviewGroup(row, recognitionGaps(row, [])), "audit");
	assert.deepEqual(recognitionGaps({ ...row, kind: "income", investmentAction: "yield" }, []), []);
	assert.ok(recognitionGaps({ ...row, investmentAction: "deposit" }, []).includes("轉入帳戶與對應交易"));
});

test("preserves distinct Polymarket deposits in one settlement and rejects unknown amounts", async () => {
	const { readPolymarket } = await import("../src/sources/polymarket.ts");
	const saved = globalThis.fetch;
	try {
		globalThis.fetch = polymarketFixture([[polyActivity("DEPOSIT", 1), polyActivity("DEPOSIT", 2), polyActivity("DEPOSIT", 2)]]);
		const result = await readPolymarket("0x" + "1".repeat(40));
		if (!("statement" in result)) throw Error("Missing statement");
		assert.deepEqual(
			result.statement.transactions.map(row => row.id),
			["fixture-hash:DEPOSIT", "fixture-hash:DEPOSIT:2", "fixture-hash:DEPOSIT:3"]
		);
		const imported = importStatement(emptyWorkspace(), "polymarket", result.statement);
		assert.equal(imported.added, 3);
		assert.equal(importStatement(imported.data, "polymarket", result.statement).duplicates, 3);
		globalThis.fetch = polymarketFixture([[{ ...polyActivity("YIELD", 1), usdc_size: null }]]);
		const unknown = await readPolymarket("0x" + "1".repeat(40));
		assert.ok("status" in unknown && unknown.status === "error");
	} finally {
		globalThis.fetch = saved;
	}
});

test("imports ether.fi asset value and cash availability without treating credit as assets", async () => {
	const { withEtherfiBalances } = await import("../src/sources/etherfi/balances.ts");
	const { assetSummary } = await import("@em-money/core/model");
	const { importStatement } = await import("../src/sync/importStatement.ts");
	const statement = bankStatement({ accounts: [{ key: "USD", name: "ether.fi Cash USD", currency: "USD", type: "電子支付" }], transactions: [] });
	const account = {
		hasVault: true,
		accountLabel: "Personal account",
		currency: "USD",
		totalBalance: "88.598086",
		availableBalance: "69.021918",
		creditLimit: "75.823042",
		borrowed: "0",
		tradingPositionsIncluded: true
	};
	const imported = importStatement(emptyWorkspace(), "etherfi", withEtherfiBalances(statement, { structuredContent: account })).data;
	const cash = imported.accounts.find(item => item.source === "etherfi")!;
	assert.equal(cash.balance, 88.598086);
	assert.equal(cash.balanceKnown, true);
	assert.equal(cash.cashSnapshot?.creditLimit, 75.823042);
	assert.equal(assetSummary(imported).availableUsd, 69.021918);
	assert.equal(assetSummary(imported).net, 2920.19291456); // 88.598086 USD × 32.96
	const debt = importStatement(
		emptyWorkspace(),
		"etherfi",
		withEtherfiBalances(statement, { content: [{ type: "text", text: JSON.stringify({ ...account, totalBalance: "50", borrowed: "100", availableBalance: "500" }) }] })
	).data;
	assert.equal(debt.accounts.find(item => item.source === "etherfi")!.balance, -50);
	assert.equal(assetSummary(debt).availableUsd, 0);
	const partial = importStatement(emptyWorkspace(), "etherfi", withEtherfiBalances(statement, { structuredContent: { ...account, tradingPositionsIncluded: false } })).data;
	assert.equal(partial.accounts.find(item => item.source === "etherfi")!.balanceKnown, false);
	assert.equal(assetSummary(partial).usdKnown, false);
	const zero = withEtherfiBalances(statement, { structuredContent: { hasVault: false, accountLabel: "Personal account" } });
	assert.equal(zero.accounts[0].balanceExact, 0);
	assert.equal(zero.accounts[0].cashSnapshot?.complete, true);
	assert.throws(() => withEtherfiBalances(statement, { isError: true }));
	assert.throws(() => withEtherfiBalances(statement, { structuredContent: { ...account, totalBalance: "Infinity" } }));
	assert.throws(() => withEtherfiBalances(statement, { structuredContent: { hasVault: true, accountLabel: "Personal account" } }));
});

test("rounds ether.fi charges and refunds symmetrically, including half-cent amounts", async () => {
	const { readEtherfiTransactions } = await import("../src/sources/etherfi/transactions.ts");
	const base = { date: "2026-11-24T22:30:00Z", type: "rain_transaction", direction: "out", currency: "USD", status: "CLEARED", merchant: "Merchant" };
	const page = {
		accountLabel: "Personal account",
		transactions: [
			{ ...base, id: "charge", amount: "0.125" },
			{ ...base, id: "refund", amount: "-0.125" },
			{ ...base, id: "tiny", amount: "0.005" }
		],
		returned: 3,
		nextPage: null,
		incomplete: false
	};
	const result = await readEtherfiTransactions(async () => ({ structuredContent: page }));
	assert.deepEqual(
		result.transactions.map(item => item.amountMinor),
		[-13, 13, -1]
	);
});

test("keeps native USDC funding precision without relabeling ether.fi USD balances", async () => {
	const { readEtherfiTransactions } = await import("../src/sources/etherfi/transactions.ts");
	const statement = await readEtherfiTransactions(async () => ({
		structuredContent: {
			accountLabel: "Cash",
			transactions: [
				{
					id: "usdc-funding",
					date: "2026-11-30T01:00:00Z",
					type: "completed_withdrawal",
					direction: "out",
					amount: "12.345678",
					currency: "USD",
					status: "CLEARED",
					token: "USDC",
					txHash: "source-hash"
				}
			],
			returned: 1,
			nextPage: null,
			incomplete: false
		}
	}));
	assert.equal(statement.accounts[0].currency, "USD");
	assert.equal(statement.transactions[0].amountExact, -12.345678);
	assert.equal(statement.transactions[0].amountMinor, -1235);
	assert.equal(statement.transactions[0].bankFields?.token, "USDC");
	const imported = importStatement(emptyWorkspace(), "etherfi", statement);
	assert.equal(imported.data.transactions[0].amount, 12.345678);
	assert.equal(imported.data.accounts.find(a => a.source === "etherfi")?.currency, "USD");
});

test("PayPal cancellation updates cancel referenced funding and preserve original amounts across reports", async () => {
	const { parsePaypalReport } = await import("../src/sources/reports/paypal.ts");
	const header = "日期,時間,名稱,類型,狀態,幣別,淨額,交易 ID,參考交易 ID,餘額\n";
	const original = parsePaypalReport(header + "2026/02/01,12:00:00,Shop,付款,已完成,USD,-100,payment,,0\n2026/02/01,12:00:00,,一般卡片存款,已完成,USD,100,funding,payment,0")!;
	const first = importStatement(emptyWorkspace(), "paypal", original);
	assert.equal(
		first.data.transactions.some(row => row.cancelled),
		false
	);
	assert.equal(first.data.transactions.find(row => row.bankFields?.["交易 id"] === "funding")?.kind, "transfer");
	const update = parsePaypalReport(header + "2026/02/02,13:00:00,Shop,付款,已取消,USD,0,payment,,0")!;
	const second = importStatement(first.data, "paypal", update);
	assert.equal(second.data.transactions.filter(row => row.cancelled).length, 2);
	const payment = second.data.transactions.find(row => row.bankFields?.["交易 id"] === "payment")!;
	assert.equal(payment.amount, 100);
	assert.equal(payment.date, "2026-02-01");
	assert.equal(payment.status, "done");
	assert.equal(importStatement(second.data, "paypal", update).duplicates, 1);
	const refund = parsePaypalReport(header + "2026/02/03,12:00:00,Shop,退款,已完成,USD,100,refund,payment,0")!;
	const third = importStatement(second.data, "paypal", refund);
	assert.equal(third.data.transactions.find(row => row.bankFields?.["交易 id"] === "refund")?.cancelled, undefined);
});
