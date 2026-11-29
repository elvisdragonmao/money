// Importing statements into the ledger: rules, own transfers, cash, flows and wallets.
import { cathayQueryRanges, syncRangeSchema } from "@em-money/core/syncRange";
import { diffWorkspace } from "@em-money/core/workspacePatch";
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

test("imports a batch of wallet screenshots and MCP rows into the same review queue", async () => {
	const password = "fixture-wallet-password";
	const mcpToken = "fixture-wallet-mcp-token-32-characters";
	const row = { date: "2026-11-25", time: "08:30", name: "測試交易", amountMinor: 6500, kind: "expense" as const, ref: "fixture-jko-1" };
	const images = Array.from({ length: 2 }, () => ({ mime: "image/png", base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==" }));
	let modelRequests = 0;
	const app = await createApp({
		password,
		path: ":memory:",
		origin: "http://localhost:4317",
		configuredBanks: new Set(["jkpay"]),
		readBank: async () => {
			throw new Error("Wallet imports must not invoke bank sync");
		},
		mcpToken,
		readScreenshots: async (config, source, batch) => {
			modelRequests++;
			assert.deepEqual(config, { provider: "codex", model: "fixture-model", effort: "low" });
			assert.equal(source, "jkpay");
			assert.equal(batch.length, 2);
			return { transactions: [row, row], unreadable: 1 };
		}
	});
	try {
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password } });
		const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
		const upload = (payload = { images }) => app.inject({ method: "POST", url: "/api/wallets/jkpay/screenshots", headers, payload });
		assert.equal((await upload()).statusCode, 409);
		assert.equal((await upload({ images: [{ mime: "image/png", base64: "YWJj" }] })).statusCode, 400);
		assert.equal(modelRequests, 0);
		const workspace = (await app.inject({ url: "/api/workspace", headers })).json();
		const settings = {
			...workspace.data,
			ai: { provider: "codex", model: "fixture-model", effort: "low" },
			mcp: { url: "http://localhost:4317/mcp", enabled: true, permissions: ["record"] }
		};
		assert.equal((await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: { revision: workspace.revision, changes: diffWorkspace(workspace.data, settings) } })).statusCode, 200);
		const loaded = await upload();
		assert.equal(loaded.statusCode, 200, loaded.body);
		const { imported, duplicates, unreadable, data } = loaded.json();
		assert.deepEqual({ imported, duplicates, unreadable }, { imported: 1, duplicates: 1, unreadable: 1 });
		assert.equal(typeof data.transactions[0].externalKey, "string");
		assert.equal(data.transactions[0].status, "pending");
		assert.equal(data.transactions[0].amount, 65);
		assert.equal(data.transactions[0].payment, "街口支付");
		assert.equal(data.accounts.find((item: { id: string }) => item.id === "wallet-jkpay").balanceKnown, false);
		assert.equal(loaded.body.includes(images[0].base64), false);
		const called = await app.inject({
			method: "POST",
			url: "/mcp",
			headers: { authorization: `Bearer ${mcpToken}`, accept: "application/json, text/event-stream" },
			payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "import_wallet_transactions", arguments: { source: "jkpay", transactions: [row, { ...row, ref: "fixture-jko-2" }] } } }
		});
		assert.equal(called.statusCode, 200, called.body);
		assert.deepEqual(JSON.parse(called.json().result.content[0].text), { imported: 1, duplicates: 1 });
		const final = (await app.inject({ url: "/api/workspace", headers })).json().data;
		assert.equal(final.transactions.length, 2);
		assert.equal(final.runs[0].source, "街口支付 MCP 匯入");
		assert.equal(modelRequests, 1);
	} finally {
		await app.close();
	}
});

test("autosaves subcategories and advance links without approving the transaction", async () => {
	const { fundingChange } = await import("@em-money/core/funding");
	const { recognitionGaps } = await import("../../web/src/features/review/reviewQueue.ts");
	const app = await createApp({
		password: "fixture-only-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		configuredBanks: new Set(),
		readBank: async () => ({ status: "skipped", detail: "not configured" })
	});
	try {
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password: "fixture-only-password" } });
		const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
		let state = (await app.inject({ url: "/api/workspace", headers })).json();
		state.data.accounts.push({ id: "cash", name: "現金", type: "現金", currency: "TWD", balance: 1000, tone: "amber" });
		const row = {
			id: "advance-fixture",
			date: "2026-11-26",
			name: "車票",
			account: "cash",
			amount: 350,
			kind: "expense" as const,
			category: "交通" as const,
			subcategory: "火車",
			status: "pending" as const,
			manual: true
		};
		const form = new FormData();
		for (const [key, value] of Object.entries({ fundingId: "F-TEST", fundingEnabled: "on", fundingMode: "new", fundingPerson: "朋友", fundingMerchant: "車站", fundingExpected: "340" }))
			form.set(key, value);
		const result = fundingChange(row, form, state.data);
		assert.equal(result.error, undefined);
		assert.equal(result.row.status, "pending");
		assert.equal(result.row.own, 10);
		const edited = { ...state.data, transactions: [...state.data.transactions, result.row], flowCases: [result.flow] };
		let response = await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: { revision: state.revision, changes: diffWorkspace(state.data, edited) } });
		assert.equal(response.statusCode, 200, response.body);
		state = (await app.inject({ url: "/api/workspace", headers })).json();
		assert.equal(state.data.transactions[0].subcategory, "火車");
		assert.equal(state.data.transactions[0].status, "pending");
		assert.equal(state.data.transactions[0].flowLink.id, "F-TEST");
		const repeated = fundingChange(state.data.transactions[0], form, state.data);
		assert.equal(repeated.flow?.id, "F-TEST");
		form.set("fundingExpected", "330");
		assert.equal(fundingChange(repeated.row, form, state.data).row.own, 20);
		form.set("fundingMode", "existing");
		form.set("fundingFlow", "F-TEST");
		form.set("fundingSide", "purchase");
		const linked = fundingChange(row, form, state.data);
		assert.equal(linked.row.flowLink?.id, "F-TEST");
		assert.equal(linked.flow, undefined);
		form.set("fundingFlow", "");
		const partial = fundingChange(linked.row, form, state.data);
		assert.ok(partial.error);
		assert.ok(recognitionGaps(partial.row, state.data.flowCases).includes("代墊資訊"));
		form.delete("fundingEnabled");
		const removed = fundingChange(repeated.row, form, state.data);
		assert.equal(removed.row.flowLink, undefined);
		assert.equal(removed.row.kind, "expense");
		assert.equal(state.data.flowCases.length, 1);
	} finally {
		await app.close();
	}
});

test("keeps excluded account history while omitting its balance from personal assets", async () => {
	const { assetSummary, applyRule } = await import("@em-money/core/model");
	const { importStatement } = await import("../src/sync/importStatement.ts");
	const { preserveSyncedData } = await import("../src/workspace/merge.ts");
	const data = emptyWorkspace();
	const imported = importStatement(
		data,
		"post",
		bankStatement({
			accounts: [{ key: "4500", name: "存簿 4500", currency: "TWD", balanceMinor: 100_000 }],
			transactions: [{ id: "one", account: "4500", date: "2026-11-26", memo: "轉入", amountMinor: 10_000 }]
		})
	).data;
	const post = imported.accounts.find(account => account.source === "post")!;
	const draft = structuredClone(imported);
	draft.accounts.find(account => account.id === post.id)!.excludeFromAssets = true;
	const saved = preserveSyncedData(imported, draft);
	assert.equal(assetSummary(saved).net, 0);
	assert.equal(saved.transactions.length, 1);
	const synced = importStatement(saved, "post", bankStatement({ accounts: [{ key: "4500", name: "存簿 4500", currency: "TWD", balanceMinor: 120_000 }], transactions: [] })).data;
	assert.equal(synced.accounts.find(account => account.id === post.id)?.excludeFromAssets, true);
	assert.equal(assetSummary(synced).localCash, 0);
	synced.accounts.push({ id: "etherfi", name: "ether.fi Cash USD", source: "etherfi", type: "電子支付", currency: "USD", balance: 123.45, balanceKnown: true, tone: "blue" });
	assert.equal(assetSummary(synced).availableUsd, 123.45);
	assert.equal(assetSummary(synced).usdKnown, true);
	synced.accounts.at(-1)!.balanceKnown = false;
	assert.equal(assetSummary(synced).availableUsd, 0);
	assert.equal(assetSummary(synced).usdKnown, false);
	const row = { id: "food", name: "FAMILY", date: "2026-11-26", account: "cash", amount: 50, status: "pending" as const, kind: "expense" as const, category: "餐飲" as const, meal: "晚餐" as const };
	const food = applyRule(row, [{ id: "family", keyword: "FAMILY", name: "全家便利商店", category: "餐飲", meal: "早餐", subcategory: "外食" }]);
	assert.equal(food.name, "全家便利商店");
	assert.equal(food.meal, "早餐");
	assert.equal(food.subcategory, "外食");
	const rail = applyRule({ ...row, name: "台鐵", meal: undefined }, [{ id: "rail", keyword: "台鐵", name: "台灣鐵路", category: "交通", subcategory: "火車" }]);
	assert.equal(rail.subcategory, "火車");
	assert.equal(rail.meal, undefined);
});

test("reapplies saved rules to all pending transactions without approving or changing bank facts", async () => {
	const { reapplyRules } = await import("../../web/src/features/review/reapplyRules.ts");
	const data = emptyWorkspace();
	data.rules = [
		{ id: "rail", kind: "merchant", keyword: "台鐵", name: "台灣鐵路", category: "交通", subcategory: "火車" },
		{ id: "food", kind: "merchant", keyword: "FAMILY", name: "全家便利商店", category: "餐飲", meal: "早餐" },
		{ id: "payment", kind: "payment", keyword: "LINE PAY", name: "LINE Pay", category: "其他" }
	];
	const row = {
		id: "old",
		date: "2020-01-01",
		name: "轉帳付款",
		raw: "台鐵 LINE PAY",
		kind: "expense" as const,
		status: "pending" as const,
		review: "category" as const,
		account: "cash",
		amount: 350,
		externalKey: "bank-id",
		flowLink: { id: "F-EXISTING", side: "purchase" as const },
		memo: "保留手動備註"
	};
	data.transactions = [
		row,
		{ ...row, id: "done", status: "done" },
		{ ...row, id: "waiting", status: "waiting" },
		{ ...row, id: "food", name: "FAMILY", raw: "FAMILY", category: "餐飲", meal: "晚餐" },
		{ ...row, id: "no-match", name: "未知", raw: "未知" },
		{ ...row, id: "meal", review: "meal", amount: 0 },
		{ ...row, id: "investment", investmentAction: "buy" }
	];
	const result = reapplyRules(data);
	assert.equal(result.checked, 5);
	assert.equal(result.matched, 2);
	assert.equal(result.changed, 2);
	assert.equal(result.transactions[0].name, "台灣鐵路");
	assert.equal(result.transactions[0].category, "交通");
	assert.equal(result.transactions[0].subcategory, "火車");
	assert.equal(result.transactions[0].payment, "LINE Pay");
	assert.equal(result.transactions[0].status, "pending");
	assert.equal(result.transactions[0].date, row.date);
	assert.equal(result.transactions[0].amount, row.amount);
	assert.equal(result.transactions[0].externalKey, row.externalKey);
	assert.equal(result.transactions[0].memo, row.memo);
	assert.deepEqual(result.transactions[0].flowLink, row.flowLink);
	assert.equal(result.transactions[1], data.transactions[1]);
	assert.equal(result.transactions[2], data.transactions[2]);
	assert.equal(result.transactions[4], data.transactions[4]);
	assert.equal(result.transactions[5], data.transactions[5]);
	assert.equal(result.transactions[6], data.transactions[6]);
	assert.equal(result.transactions[3].meal, "早餐");
	assert.equal(result.transactions[3].subcategory, undefined);
	assert.equal(reapplyRules({ ...data, transactions: result.transactions }).changed, 0);
	assert.equal(data.transactions[0].name, "轉帳付款");
});

test("classifies investment yield and interest while preserving source investment actions", async () => {
	const { reapplyRules } = await import("../../web/src/features/review/reapplyRules.ts");
	const { workspaceSchema } = await import("@em-money/core/model");
	const data = emptyWorkspace();
	const row = {
		id: "yield",
		date: "2026-11-26",
		name: "Polymarket 持倉收益",
		raw: "原始 ID",
		bankFields: { 說明: "Polymarket 持倉收益" },
		account: "cash",
		amount: 0.138395,
		investmentAction: "yield" as const,
		kind: "income" as const,
		status: "pending" as const
	};
	data.transactions = [
		row,
		{ ...row, id: "interest", name: "存款利息", bankFields: { 說明: "存款利息" }, investmentAction: undefined, amount: 12 },
		{ ...row, id: "buy", kind: "expense", investmentAction: "buy" },
		{ ...row, id: "done", status: "done" }
	];
	data.rules = [
		{ id: "yield-rule", keyword: "持倉收益", name: "Polymarket 持倉收益", category: "投資", subcategory: "持倉收益" },
		{ id: "interest-rule", keyword: "存款利息", name: "存款利息", category: "投資", subcategory: "利息" }
	];
	const result = reapplyRules(data);
	assert.equal(result.changed, 2);
	const parsed = workspaceSchema.parse({ ...data, transactions: result.transactions });
	assert.equal(parsed.transactions[0].category, "投資");
	assert.equal(parsed.transactions[0].subcategory, "持倉收益");
	assert.equal(parsed.transactions[0].investmentAction, "yield");
	assert.equal(parsed.transactions[0].kind, "income");
	assert.equal(parsed.transactions[0].status, "pending");
	assert.equal(parsed.transactions[0].amount, row.amount);
	assert.equal(parsed.transactions[1].category, "投資");
	assert.equal(parsed.transactions[1].subcategory, "利息");
	assert.deepEqual(result.transactions[2], data.transactions[2]);
	assert.deepEqual(result.transactions[3], data.transactions[3]);
	assert.equal(reapplyRules(parsed).changed, 0);
});

test("pairs reciprocal own-account transfers without matching unrelated same-amount transactions", async () => {
	const { recognizeOwnTransfers } = await import("@em-money/core/ownTransfers");
	const { totals } = await import("@em-money/core/model");
	const { flowBalances } = await import("@em-money/core/fundFlows");
	const data = emptyWorkspace();
	data.accounts = [
		{ id: "a", name: "郵局 A", number: "111111110011", source: "post", type: "銀行帳戶", currency: "TWD", balance: 1000, tone: "blue" },
		{ id: "b", name: "郵局 B", number: "222222220022", source: "post", type: "銀行帳戶", currency: "TWD", balance: 2000, tone: "blue", excludeFromAssets: true }
	];
	const out = {
		id: "out",
		date: "2026-11-26",
		time: "12:34:01",
		name: "網路轉帳",
		bankFields: { 備註: "822-000222222220022" },
		amount: 500,
		account: "a",
		kind: "expense" as const,
		status: "pending" as const
	};
	const incoming = { ...out, id: "in", time: "12:35", account: "b", kind: "income" as const, bankFields: { 備註: "1111****0011" } };
	data.transactions = [out, incoming];
	const paired = recognizeOwnTransfers(data);
	assert.equal(paired.flowCases?.length, 1);
	const id = paired.flowCases![0].id;
	assert.deepEqual(paired.transactions[0].flowLink, { id, side: "out" });
	assert.deepEqual(paired.transactions[1].flowLink, { id, side: "in" });
	assert.equal(paired.transactions[0].kind, "expense");
	assert.equal(paired.transactions[1].kind, "income");
	assert.equal(paired.transactions[0].status, "pending");
	assert.equal(paired.transactions[1].status, "pending");
	assert.equal(data.transactions[0].flowLink, undefined);
	assert.equal(recognizeOwnTransfers(paired).flowCases?.length, 1);
	const done = { ...paired, transactions: paired.transactions.map(row => ({ ...row, status: "done" as const })) };
	assert.deepEqual(totals(done.transactions, done.accounts, done.flowCases), { income: 0, expense: 0, net: 0 });
	assert.equal(flowBalances(done, done.flowCases!).get(id)?.out, 500);
	assert.equal(flowBalances(done, done.flowCases!).get(id)?.in, 500);
	for (const transactions of [
		[out, incoming, { ...incoming, id: "ambiguous" }],
		[{ ...out, bankFields: { 備註: "999999999999" } }, incoming],
		[out, { ...incoming, amount: 501 }],
		[out, { ...incoming, time: "14:00" }],
		[out, { ...incoming, status: "done" as const }],
		[{ ...out, unlinkedFlow: true }, incoming],
		[
			{ ...out, bankFields: { 備註: "999999999999" } },
			{ ...incoming, bankFields: { 備註: "888888888888" } }
		]
	])
		assert.equal(recognizeOwnTransfers({ ...data, transactions }).flowCases?.length ?? 0, 0);
	assert.equal(recognizeOwnTransfers({ ...data, accounts: data.accounts.map(a => (a.id === "b" ? { ...a, currency: "USD" as const } : a)) }).flowCases?.length ?? 0, 0);
});

test("recognizes own transfers as soon as the second account is imported and remains idempotent", async () => {
	const { importStatement } = await import("../src/sync/importStatement.ts");
	const a = "111111110011",
		b = "222222220022";
	const first = importStatement(
		emptyWorkspace(),
		"post",
		bankStatement({
			accounts: [{ key: "a", number: a, name: "存簿 A", currency: "TWD", balanceMinor: 10000 }],
			transactions: [{ id: "out", account: "a", date: "2026-11-26", time: "17:54", memo: "網路轉帳", amountMinor: -50000, bankFields: { 摘要: "網路轉帳", 備註: b } }]
		})
	);
	assert.equal(first.data.flowCases?.length ?? 0, 0);
	const statement = bankStatement({
		accounts: [{ key: "b", number: b, name: "存簿 B", currency: "TWD", balanceMinor: 50000 }],
		transactions: [{ id: "in", account: "b", date: "2026-11-26", time: "17:54", memo: "網路轉帳", amountMinor: 50000, bankFields: { 摘要: "網路轉帳", 備註: a } }]
	});
	const second = importStatement(first.data, "post", statement);
	assert.equal(second.data.flowCases?.length, 1);
	assert.equal(second.data.transactions[0].flowLink?.id, second.data.transactions[1].flowLink?.id);
	assert.equal(second.data.transactions[0].status, "pending");
	assert.equal(second.data.transactions[1].status, "pending");
	const repeated = importStatement(second.data, "post", statement);
	assert.equal(repeated.duplicates, 1);
	assert.equal(repeated.added, 0);
	assert.equal(repeated.data.flowCases?.length, 1);
	assert.equal(repeated.data.transactions.length, 2);
});

test("imports the merchant list idempotently with literal punctuation and explicit food subcategories", async () => {
	const { merchantRuleEntries, mergeMerchantRules } = await import("@em-money/core/merchantRules");
	const { applyRule, matchKeyword, workspaceSchema } = await import("@em-money/core/model");
	const original = [{ id: "existing", kind: "merchant" as const, keyword: "連加＊泰筷-陽", name: "舊名稱", category: "其他" as const }];
	const merged = mergeMerchantRules(original);
	assert.equal(merchantRuleEntries.length, 59);
	assert.equal(merged.imported, 58);
	assert.equal(merged.duplicateRows, 1);
	assert.equal(merged.added, 57);
	assert.equal(merged.updated, 1);
	const thai = merged.rules.find(rule => rule.id === "existing")!;
	assert.equal(thai.name, "泰筷");
	assert.equal(thai.category, "餐飲");
	const parsed = workspaceSchema.parse({ ...emptyWorkspace(), rules: merged.rules });
	const repeated = mergeMerchantRules(parsed.rules);
	assert.equal(repeated.added, 0);
	assert.equal(repeated.updated, 0);
	assert.equal(repeated.rules.length, 58);
	const row = {
		id: "one",
		date: "2026-11-27",
		name: "連加＊拉亞漢堡－新竹交大店",
		raw: "原始交易",
		account: "cash",
		amount: 100,
		kind: "expense" as const,
		status: "pending" as const,
		category: "餐飲" as const,
		meal: "晚餐" as const
	};
	const breakfast = applyRule(row, merged.rules);
	assert.equal(breakfast.name, "拉亞漢堡");
	assert.equal(breakfast.subcategory, "外食");
	assert.equal(breakfast.meal, "早餐");
	const generic = applyRule({ ...row, name: "連加*拉亞漢堡－其他分店" }, merged.rules);
	assert.equal(generic.meal, "晚餐");
	const drink = applyRule({ ...row, name: "連加＊交大－茶 原始分店名稱" }, merged.rules);
	assert.equal(drink.name, "連加＊交大－茶 原始分店名稱");
	assert.equal(drink.subcategory, "飲料");
	assert.equal(drink.meal, "晚餐");
	assert.equal(applyRule({ ...row, name: "連支*細鳳果茶-交大店" }, merged.rules).name, "細鳳果茶");
	assert.equal(applyRule({ ...row, name: "異?館" }, merged.rules).name, "異人館");
	assert.equal(applyRule({ ...row, name: "台灣麥當勞" }, merged.rules).name, "麥當勞");
	assert.equal(applyRule({ ...row, name: "APPLE   MUSIC" }, merged.rules).subcategory, "音樂");
	assert.equal(
		matchKeyword(
			"連加xx交大-茶",
			merged.rules.filter(rule => rule.keyword === "連加*交大-茶"),
			"merchant"
		),
		undefined
	);
	assert.throws(() => workspaceSchema.parse({ ...emptyWorkspace(), rules: [{ id: "bad", keyword: "PAY", name: "", kind: "payment", category: "其他" }] }));
	assert.equal(original[0].name, "舊名稱");
});

test("links resale purchases, fees and sales without treating them as reimbursements", async () => {
	const { fundingChange } = await import("@em-money/core/funding");
	const { workspaceSchema, totals } = await import("@em-money/core/model");
	const { allowedFlowSides, connectRow, flowBalances, summarizeFlow, outstandingAdvances } = await import("@em-money/core/fundFlows");
	const data = emptyWorkspace();
	data.accounts = [{ id: "cash", name: "現金", type: "現金", currency: "TWD", balance: 1000, tone: "blue" }];
	const purchase = {
		id: "purchase",
		date: "2026-11-27",
		name: "商品進貨",
		account: "cash",
		amount: 300,
		kind: "expense" as const,
		status: "done" as const,
		category: "轉賣" as const,
		subcategory: "進貨"
	};
	const form = new FormData();
	for (const [key, value] of Object.entries({
		fundingId: "F-RESALE",
		fundingEnabled: "on",
		fundingMode: "new",
		fundingKind: "resale",
		fundingPerson: "買家",
		fundingMerchant: "商品",
		fundingExpected: "500"
	}))
		form.set(key, value);
	const created = fundingChange(purchase, form, data);
	assert.equal(created.error, undefined);
	assert.equal(created.flow?.kind, "resale");
	assert.equal(created.row.kind, "expense");
	assert.equal(created.row.amount, 300);
	assert.equal(created.row.category, "轉賣");
	data.flowCases = [created.flow!];
	const sale = connectRow({ ...purchase, id: "sale", name: "銷售收款", amount: 500, kind: "income", subcategory: "銷售" }, created.flow!, "receive");
	const fee = connectRow({ ...purchase, id: "fee", name: "平台手續費", amount: 20, subcategory: "手續費" }, created.flow!, "purchase");
	assert.equal(sale.kind, "income");
	assert.equal(fee.kind, "expense");
	assert.deepEqual(
		allowedFlowSides(sale, created.flow!, data).map(p => p.side),
		["receive"]
	);
	assert.deepEqual(
		allowedFlowSides(fee, created.flow!, data).map(p => p.side),
		["purchase"]
	);
	assert.deepEqual(allowedFlowSides({ ...sale, account: "usd" }, created.flow!, { ...data, accounts: [...data.accounts, { ...data.accounts[0], id: "usd", currency: "USD" }] }), []);
	data.transactions = [created.row, sale, fee, { ...sale, id: "pending", status: "pending" }, { ...fee, id: "skipped", skip: true }];
	const parsed = workspaceSchema.parse(data);
	const summary = summarizeFlow(created.flow!, flowBalances(parsed, parsed.flowCases!));
	assert.equal(summary.paid.receive, 500);
	assert.equal(summary.paid.purchase, 320);
	assert.equal(summary.paid.receive - summary.paid.purchase, 180);
	assert.equal(summary.dueIn, 0);
	assert.equal(summary.dueOut, 0);
	assert.equal(outstandingAdvances(parsed), 0);
	assert.equal(totals(parsed.transactions, parsed.accounts, parsed.flowCases).income, 500);
	const incomingForm = new FormData();
	for (const [key, value] of form) incomingForm.set(key, value);
	incomingForm.set("fundingExpected", "0");
	incomingForm.set("fundingId", "F-SECONDHAND");
	const secondhand = fundingChange({ ...sale, flowLink: undefined, subcategory: "二手出售" }, incomingForm, data);
	assert.equal(secondhand.flow?.expectedOut, 0);
	assert.equal(secondhand.row.kind, "income");
	assert.deepEqual(
		allowedFlowSides(fee, secondhand.flow!, data).map(plan => plan.side),
		["purchase"]
	);
	assert.equal(summarizeFlow(created.flow!, flowBalances({ ...parsed, transactions: [{ ...sale, amount: 100 }, fee] }, parsed.flowCases!)).dueIn, 400);
	const legacyForm = new FormData();
	for (const [key, value] of form) legacyForm.set(key, value);
	legacyForm.delete("fundingKind");
	const legacy = fundingChange(purchase, legacyForm, data);
	assert.equal(legacy.flow?.kind, "advance");
	assert.equal(legacy.row.kind, "advance");
});

test("credits imported ATM withdrawals to cash once without duplicating bank debits", async () => {
	const { recognizeOwnTransfers } = await import("@em-money/core/ownTransfers");
	const { balanceFor, totals, assetSummary } = await import("@em-money/core/model");
	const { flowBalances } = await import("@em-money/core/fundFlows");
	const data = emptyWorkspace();
	data.accounts.push({ id: "bank", name: "個人帳戶", type: "銀行帳戶", source: "chinatrust", currency: "TWD", balance: 9000, tone: "blue" });
	const withdrawal = {
		id: "atm",
		date: "2026-11-27",
		time: "12:34",
		account: "bank",
		amount: 1000,
		name: "現金提 · ＡＴＭ",
		bankFields: { 摘要: "現金提", 備註: "ＡＴＭ" },
		kind: "expense" as const,
		status: "pending" as const,
		externalKey: "atm"
	};
	data.transactions = [withdrawal];
	const recognized = recognizeOwnTransfers(data);
	assert.equal(recognized.transactions[0].kind, "expense");
	assert.equal(recognized.transactions[0].status, "pending");
	assert.equal(recognized.transactions[0].peer?.account, "cash");
	assert.equal(recognized.transactions[0].flowLink?.side, "pair");
	assert.equal(balanceFor(data.accounts[0], recognized.transactions), 1000);
	assert.equal(balanceFor(data.accounts[1], recognized.transactions), 9000);
	assert.equal(assetSummary(recognized).cash, 10000);
	assert.equal(flowBalances(recognized, recognized.flowCases!).get(recognized.flowCases![0].id)?.in, 1000);
	assert.deepEqual(recognizeOwnTransfers(recognized), recognized);
	const confirmed = { ...recognized, transactions: recognized.transactions.map(row => ({ ...row, status: "done" as const })) };
	assert.equal(balanceFor(data.accounts[0], confirmed.transactions), 1000);
	assert.equal(totals(confirmed.transactions, confirmed.accounts, confirmed.flowCases).expense, 0);
	assert.equal(
		balanceFor(data.accounts[0], [...confirmed.transactions, { id: "meal", name: "餐費", date: withdrawal.date, account: "cash", amount: 150, kind: "expense", status: "done", manual: true }]),
		850
	);
	assert.equal(
		balanceFor(
			data.accounts[0],
			recognized.transactions.map(row => ({ ...row, skip: true }))
		),
		0
	);
	assert.equal(
		balanceFor(
			data.accounts[0],
			recognized.transactions.map(row => ({ ...row, flowLink: undefined, peer: undefined, unlinkedFlow: true }))
		),
		0
	);
	const changed = recognizeOwnTransfers({ ...recognized, transactions: recognized.transactions.map(row => ({ ...row, amount: 2000 })) });
	assert.equal(balanceFor(data.accounts[0], changed.transactions), 2000);
	assert.equal(changed.flowCases![0].expectedIn, 2000);
	const imported = bankStatement({
		accounts: [{ key: "savings", name: "銀行帳戶", currency: "TWD", balanceMinor: 900000 }],
		transactions: [{ id: "atm-1", account: "savings", date: "2026-11-27", memo: "CD提款 · ATM", amountMinor: -100000 }]
	});
	const first = importStatement(emptyWorkspace(), "taishin", imported).data;
	const repeat = importStatement(first, "taishin", imported).data;
	assert.equal(
		balanceFor(
			first.accounts.find(a => a.id === "cash")!,
			first.transactions
		),
		1000
	);
	assert.equal(repeat.flowCases!.length, 1);
	assert.equal(repeat.transactions.length, 1);
});

test("does not confuse excluded accounts, wallet withdrawals or withdrawal fees with personal cash", async () => {
	const { recognizeOwnTransfers } = await import("@em-money/core/ownTransfers");
	const data = emptyWorkspace();
	data.accounts.push(
		{ id: "bank", name: "銀行", type: "銀行帳戶", source: "post", currency: "TWD", balance: 10000, tone: "blue" },
		{ id: "mom", name: "存簿4500", type: "銀行帳戶", source: "post", currency: "TWD", balance: 50000, excludeFromAssets: true, tone: "blue" }
	);
	const base = { date: "2026-11-27", amount: 1000, kind: "expense" as const, status: "pending" as const, account: "bank", name: "跨行提款" };
	data.transactions = [
		{ ...base, id: "mom", account: "mom" },
		{ ...base, id: "fee", name: "跨行提款手續費" },
		{ ...base, id: "wallet", name: "LINE Pay 提領", kind: "income" },
		{ ...base, id: "crypto", name: "ether.fi withdrawal", investmentAction: "withdrawal" },
		{ ...base, id: "waiting", status: "waiting" },
		{ ...base, id: "rejected", unlinkedFlow: true },
		{ ...base, id: "manual", manual: true },
		{ ...base, id: "refund", name: "提款沖正" }
	];
	const result = recognizeOwnTransfers(data);
	assert.equal(result.flowCases!.length, 0);
	assert.deepEqual(result.transactions, data.transactions);
	const fx = { ...data, accounts: data.accounts.map(a => (a.id === "bank" ? { ...a, currency: "USD" as const } : a)), transactions: [{ ...base, id: "foreign" }] };
	assert.equal(recognizeOwnTransfers(fx).flowCases!.length, 0);
});

test("resolves automatic food subcategories only from valid local transaction times", async () => {
	const { automaticMeal, resolveSubcategory } = await import("@em-money/core/categories");
	for (const [time, meal] of [
		["04:59", "宵夜"],
		["05:00", "早餐"],
		["09:59:59", "早餐"],
		["10:00", "午餐"],
		["14:00", "點心"],
		["17:00", "晚餐"],
		["21:00", "宵夜"]
	])
		assert.equal(automaticMeal(time), meal);
	assert.equal(automaticMeal(undefined), undefined);
	assert.equal(automaticMeal("25:00"), undefined);
	assert.equal(resolveSubcategory("餐飲", "auto", "12:00"), undefined);
	assert.equal(resolveSubcategory("餐飲", "飲料", "12:00"), "飲料");
	assert.equal(resolveSubcategory("交通", "auto", "12:00"), undefined);
});

test("persists short flow numbers across edits, deletion, new flows and stale requests", async () => {
	const { openWorkspace } = await import("../src/storage/database.ts");
	const { flowCode } = await import("@em-money/core/flowNumbers");
	const { withFlowNumbers, flowsFor, linkOf } = await import("@em-money/core/fundFlows");
	const data = emptyWorkspace();
	const flow = { id: "long-legacy-identifier", name: "代墊", kind: "advance" as const, currency: "TWD" as const, from: "朋友", via: "我", to: "店家", expectedIn: 300, expectedOut: 300 };
	data.flowCases = [flow, { ...flow, id: "another-long-identifier" }];
	data.transactions = [{ id: "purchase", name: "代墊", date: "2026-11-27", account: "cash", amount: 300, kind: "expense", status: "pending", flowLink: { id: flow.id, side: "purchase" } }];
	const db = openWorkspace(":memory:", data);
	try {
		const first = db.read();
		const unchanged = ({ revision }: { revision: number }) => revision === first.revision;
		assert.deepEqual(first.data.flowCases!.map(flowCode), ["T1", "T2"]);
		assert.equal(first.data.nextFlowNumber, 3);
		assert.deepEqual(first.data.transactions, data.transactions);
		const reordered = db.change(current => ({ ...current, nextFlowNumber: 1, flowCases: current.flowCases!.toReversed().map(f => ({ ...f, number: 99 })) }), unchanged)!;
		assert.deepEqual(reordered.data.flowCases!.map(flowCode), ["T2", "T1"]);
		assert.equal(reordered.data.nextFlowNumber, 3);
		assert.equal(
			db.change(current => current, unchanged),
			undefined
		);
		db.change(current => ({ ...current, flowCases: current.flowCases!.filter(f => f.id === flow.id) }));
		const added = db.change(current => withFlowNumbers({ ...current, flowCases: [...current.flowCases!, { ...flow, id: "new", number: 1 }] }))!;
		assert.deepEqual(added.data.flowCases!.map(flowCode), ["T1", "T3"]);
		assert.equal(added.data.nextFlowNumber, 4);
		assert.deepEqual(withFlowNumbers(added.data), added.data);
		assert.equal(linkOf(added.data.transactions[0], flowsFor(added.data))?.id, flow.id);
	} finally {
		db.close();
	}
	const legacy = emptyWorkspace();
	legacy.transactions = [
		{ id: "old", name: "本人互轉", date: "2026-11-27", account: "bank", amount: 100, kind: "transfer", status: "done", peer: { account: "cash", amount: 100, date: "2026-11-27" } }
	];
	const migrated = withFlowNumbers(legacy);
	assert.equal(migrated.flowCases!.length, 1);
	assert.equal(flowCode(migrated.flowCases![0]), "T1");
	assert.equal(linkOf(migrated.transactions[0], flowsFor(migrated))?.id, migrated.flowCases![0].id);
	assert.deepEqual(withFlowNumbers(migrated), migrated);
});

test("keeps repeated identical wallet purchases in one batch and still deduplicates a re-uploaded batch", async () => {
	const { importWallet } = await import("../src/wallet/screenshots.ts");
	const coffee = { date: "2026-11-20", time: null, name: "7-ELEVEN", amountMinor: 4_500, kind: "expense" as const };
	const first = importWallet(emptyWorkspace(), "jkpay", [coffee, coffee], "MCP 匯入");
	assert.deepEqual(first.result, { imported: 2, duplicates: 0 });
	const again = importWallet(first.data, "jkpay", [coffee, coffee], "MCP 匯入");
	assert.deepEqual(again.result, { imported: 0, duplicates: 2 });
	const single = importWallet(emptyWorkspace(), "jkpay", [coffee], "MCP 匯入");
	assert.equal(single.data.transactions[0].id, first.data.transactions.find(row => row.id === single.data.transactions[0].id)?.id, "the first occurrence keeps its previous id");
});

test("treats cash deposits as money moving from 隨身現金 to the bank, not income", async () => {
	const { recognizeOwnTransfers } = await import("@em-money/core/ownTransfers");
	const { balanceFor, totals } = await import("@em-money/core/model");
	const data = emptyWorkspace();
	data.accounts[0].balance = 5000;
	data.accounts.push({ id: "bank", name: "國泰", type: "銀行帳戶", source: "cathay", currency: "TWD", balance: 30000, tone: "blue" });
	const credit = { date: "2026-11-21", kind: "income" as const, status: "pending" as const, account: "bank" };
	data.transactions = [
		{ ...credit, id: "cash", name: "現金", amount: 2200, bankFields: { 摘要: "現金" } },
		{ ...credit, id: "cd", name: "CD存款", amount: 800 },
		{ ...credit, id: "withdrawal", name: "現金提", amount: 1000, kind: "expense" },
		{ ...credit, id: "transfer", name: "轉帳存", amount: 7000 },
		{ ...credit, id: "interest", name: "存款息", amount: 2 }
	];
	const result = recognizeOwnTransfers(data);
	const paired = result.transactions.filter(row => row.flowLink?.side === "pair").map(row => row.id);
	assert.deepEqual(paired.toSorted(), ["cash", "cd", "withdrawal"]);
	const cash = result.accounts.find(account => account.id === "cash")!;
	assert.equal(balanceFor(cash, result.transactions), 5000 - 2200 - 800 + 1000);
	assert.equal(result.flowCases!.find(flow => flow.origin === "cash")?.fromAccount, "cash");
	const done = result.transactions.map(row => ({ ...row, status: "done" as const }));
	assert.equal(totals(done, result.accounts, result.flowCases).income, 7000 + 2, "only the transfer and interest are income");
	assert.deepEqual(recognizeOwnTransfers(result), result, "recognition is idempotent");
});

test("reapplying clears stale suggested and manual values from every pending row but preserves approvals", async () => {
	const { reapplyRules } = await import("../../web/src/features/review/reapplyRules.ts");
	const data = emptyWorkspace();
	data.rules = [{ id: "r", keyword: "shop", name: "新的商家", category: "餐飲", subcategory: "外食" }];
	const row = {
		id: "pending",
		date: "2026-11-30",
		time: "12:30",
		name: "錯誤舊店名",
		raw: "shop",
		category: "交通",
		subcategory: "火車",
		meal: "晚餐" as const,
		autoSubcategory: false,
		payment: "舊支付",
		account: "cash",
		amount: 2,
		kind: "expense" as const,
		status: "pending" as const,
		review: "category" as const
	};
	data.transactions = [row, { ...row, id: "removed", raw: "unknown" }, { ...row, id: "done", status: "done" }];
	const result = reapplyRules(data);
	assert.equal(result.transactions[0].name, "新的商家");
	assert.equal(result.transactions[0].subcategory, "外食");
	assert.equal(result.transactions[0].meal, "午餐");
	assert.equal(result.transactions[0].payment, undefined);
	assert.equal(result.transactions[1].category, undefined);
	assert.equal(result.transactions[1].subcategory, undefined);
	assert.equal(result.transactions[1].meal, undefined);
	assert.equal(result.transactions[1].name, "unknown");
	assert.equal(result.transactions[2], data.transactions[2]);
	assert.equal(result.changed, 2);
	assert.equal(reapplyRules({ ...data, transactions: result.transactions }).changed, 0);
});
