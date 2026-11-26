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

async function completedJob(app: Awaited<ReturnType<typeof createApp>>, headers: { cookie: string }, id: string) {
	for (let i = 0; i < 20; i++) {
		const state = (await app.inject({ url: `/api/sync/jobs/${id}`, headers })).json();
		if (state.status !== "running") return state;
		await setTimeout(10);
	}
	throw new Error("Sync job did not finish");
}

test("imports provider rows once and rejects stale edits to a synchronized ledger", async () => {
	const bankData = bankStatement({
		accounts: [{ key: "checking", name: "銀行帳戶", currency: "TWD", balanceMinor: 75_000 }],
		transactions: [{ account: "checking", id: "record-1", date: "2026-11-25", memo: "早餐", amountMinor: -5_500 }]
	});
	const app = await createApp({
		password: "fixture-only-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		configuredBanks: new Set(["line"]),
		readBank: async bank => (bank === "line" ? { statement: bankData } : { status: "skipped", detail: "尚未設定" })
	});
	try {
		assert.equal((await app.inject("/api/workspace")).statusCode, 401);
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password: "fixture-only-password" } });
		assert.equal(login.statusCode, 200);
		const setCookie = login.headers["set-cookie"];
		assert.equal(typeof setCookie, "string");
		const headers = { cookie: String(setCookie).split(";")[0] };
		const beforeSync = (await app.inject({ url: "/api/workspace", headers })).json();
		const post = (url: string, payload: object = {}) => app.inject({ method: "POST", url, headers, payload });
		assert.deepEqual(login.json().syncMethods, { line: "browser" });
		assert.equal((await post("/api/sync")).statusCode, 409);
		assert.equal((await post("/api/sync/jobs", { source: "line" })).statusCode, 409);
		assert.equal((await post("/api/sync/jobs", { source: "jkpay", authorize: true })).statusCode, 409);
		const authorizing = await post("/api/sync/jobs", { source: "line", authorize: true });
		assert.equal(authorizing.statusCode, 202, authorizing.body);
		const authorized = await completedJob(app, headers, authorizing.json().id);
		assert.equal(authorized.result, "完成");
		assert.equal(authorized.count, 1);
		const sync = await post("/api/sync");
		assert.equal(sync.statusCode, 200, sync.body);
		assert.equal(sync.json().data.runs[0].count, 0);
		const synced = (await app.inject({ url: "/api/workspace", headers })).json();
		assert.equal(synced.data.transactions.length, 1);
		assert.equal(synced.data.runs[0].duplicates, 1);
		const stale = await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: beforeSync });
		assert.equal(stale.statusCode, 409);

		const account = synced.data.accounts.find((item: { source?: string }) => item.source === "line");
		account.balance = 0;
		synced.data.transactions[0].amount = 1;
		synced.data.transactions[0].category = "餐飲";
		const save = await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: synced });
		assert.equal(save.statusCode, 200);
		assert.equal(save.json().data.accounts.find((item: { source?: string }) => item.source === "line").balance, 750);
		assert.equal(save.json().data.transactions[0].amount, 55);
		assert.equal(save.json().data.transactions[0].category, "餐飲");
		assert.equal((await post("/api/sources/line", { status: "off" })).statusCode, 200);
		assert.equal((await post("/api/sync/jobs", { source: "line" })).statusCode, 409);
		assert.equal((await post("/api/sync")).statusCode, 409);
		await app.inject({ method: "DELETE", url: "/api/session", headers });
		assert.equal((await app.inject({ url: "/api/workspace", headers })).statusCode, 401);
	} finally {
		await app.close();
	}
});

test("parses signed amounts and dates from both netbank table formats", () => {
	const line = parseDepositTable({
		headings: ["時間", "摘要", "金額"],
		rows: [
			["2026年11月25日 01:40", "早餐", "支出 NT$55"],
			["2026年11月25日 14:10", "轉入", "存入 NT$1,005"]
		]
	});
	assert.deepEqual(
		line?.map(row => row.amountMinor),
		[-5500, 100500]
	);
	const twoColumns = parseDepositTable({ headings: ["交易日", "摘要", "存入金額", "支出金額", "餘額"], rows: [["115/11/25", "交易", "-", "1,000", "4,000"]] });
	assert.deepEqual(twoColumns, [{ date: "2026-11-25", memo: "交易", amountMinor: -100000, balanceMinor: 400000 }]);
	assert.throws(() => parseDepositTable({ headings: ["時間", "摘要", "金額"], rows: [["2026年11月25日", "交易", "NT$1,000"]] }));
});

test("reads Cathay transaction date, time and posting date from the displayed columns", () => {
	assert.deepEqual(
		parseDepositTable({
			headings: ["交易日期", "帳務日期", "說明", "提出", "存入", "餘額", "交易資訊", "備註"],
			rows: [
				["2026/11/24\n22:10", "2026/11/25", "測試支出", "1,050", "—", "8,950", "", ""],
				["2026/11/25\n08:15", "2026/11/25", "測試收入", "—", "120", "9,070", "", ""]
			]
		}),
		[
			{ date: "2026-11-24", posted: "2026-11-25", time: "22:10", memo: "測試支出", bankFields: { 說明: "測試支出" }, amountMinor: -105000, balanceMinor: 895000 },
			{ date: "2026-11-25", posted: "2026-11-25", time: "08:15", memo: "測試收入", bankFields: { 說明: "測試收入" }, amountMinor: 12000, balanceMinor: 907000 }
		]
	);
});

test("validates challenges of parallel providers and scopes images to the initiating session", async () => {
	const reads: string[] = [];
	const supplied: (string | undefined)[] = [];
	const config = {
		password: "fixture-only-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		configuredBanks: new Set(bankIds),
		workerToken: "fixture-worker-token-with-32-characters",
		readBank: async (bank: (typeof bankIds)[number], verification?: import("../src/sync/jobs.ts").Verification) => {
			reads.push(bank);
			if (bank === "post") supplied.push(await verification?.ask({ kind: "image", image: Buffer.from("fake-png") }));
			if (bank === "cathay") {
				verification?.step?.("sms_reported", { expected: "已傳送簡訊動態密碼", observed: "已傳送簡訊動態密碼" });
				supplied.push(await verification?.ask({ kind: "sms", expiresInMs: 174_000 }));
			}
			return { status: "skipped" as const, detail: "測試" };
		}
	};
	const app = await createApp(config);
	try {
		const signIn = async () => {
			const response = await app.inject({ method: "POST", url: "/api/session", payload: { password: config.password } });
			assert.equal(response.statusCode, 200);
			return { cookie: String(response.headers["set-cookie"]).split(";")[0] };
		};
		const headers = await signIn();
		const other = await signIn();
		for (const id of ["cathay", "post"]) {
			const response = await app.inject({
				method: "POST",
				url: `/api/connector-result/${id}`,
				headers: { authorization: `Bearer ${config.workerToken}` },
				payload: { accounts: [{ key: "checking", name: "銀行帳戶", currency: "TWD" }], transactions: [] }
			});
			assert.equal(response.statusCode, 200, response.body);
		}
		const started = await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload: {} });
		assert.equal(started.statusCode, 202, started.body);
		assert.deepEqual(reads, ["cathay", "post"]);
		const url = `/api/sync/jobs/${started.json().id}`;
		const state = (await app.inject({ url, headers })).json();
		assert.equal(state.challenges.length, 2);
		assert.equal(JSON.stringify(state).includes("fake-png"), false);
		assert.deepEqual(
			state.trace.map((source: { events: { step: string }[] }) => source.events.map(event => event.step)),
			[
				["start", "range_requested", "sms_reported", "sms_waiting"],
				["start", "range_requested", "image_waiting"]
			]
		);
		const [sms, image] = state.challenges;
		const smsLifetime = sms.expiresAt - state.trace[0].events.at(-1).at;
		assert.ok(smsLifetime >= 174_000 && smsLifetime < 174_100);
		const prompt = `${url}/challenges/${image.id}`;
		assert.equal((await app.inject({ url: `${prompt}/image`, headers: other })).statusCode, 404);
		const png = await app.inject({ url: `${prompt}/image`, headers });
		assert.equal(png.body, "fake-png");
		assert.equal(png.headers["cache-control"], "no-store");
		const post = (path: string, payload: object | string) => app.inject({ method: "POST", url: path, headers: { ...headers, "Content-Type": "application/json" }, payload });
		assert.equal((await post(`${url}/challenges/${sms.id}`, { code: "invalid" })).statusCode, 400);
		assert.equal((await post(`${url}/challenges/${sms.id}`, { code: "123456" })).statusCode, 204);
		assert.equal((await post(prompt, "null")).statusCode, 204);
		assert.equal((await app.inject({ url: `${prompt}/image`, headers })).statusCode, 404);
		await setTimeout(5);
		assert.deepEqual(supplied, ["123456", undefined]);
		const finished = (await app.inject({ url, headers })).json();
		assert.equal(finished.status, "done");
		const saved = (await app.inject({ url: "/api/workspace", headers })).json().data.runs[0];
		assert.equal(finished.runId, saved.id);
		assert.deepEqual(
			saved.checks.map((check: { trace: { step: string }[] }) => check.trace.map(event => event.step)),
			[
				["start", "range_requested", "sms_reported", "sms_waiting", "answer_received", "skipped"],
				["start", "range_requested", "image_waiting", "answer_skipped", "skipped"]
			]
		);
		assert.deepEqual(saved.checks[0].trace[2].evidence, { expected: "已傳送簡訊動態密碼", observed: "已傳送簡訊動態密碼" });

		reads.length = 0;
		assert.equal((await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload: { source: "wise", authorize: true } })).statusCode, 202);
		assert.deepEqual(reads, ["wise"]);
	} finally {
		await app.close();
	}
});

test("records SMS timeouts without retaining a verification code or image", async t => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
	const jobs = createSyncJobs(async (_owner, _scope, verification, update) => {
		const answer = await verification("cathay", step => update("cathay", { step, at: Date.now() })).ask({ kind: "sms" });
		assert.equal(answer, undefined);
		return { count: 0, result: "未完成" };
	});
	const started = jobs.start("fixture-owner", { source: "cathay", authorize: true });
	assert.equal(started?.status, "running");
	assert.ok(started);
	const challenge = started.challenges[0].id;
	t.mock.timers.tick(120_000);
	await jobs.close();
	assert.equal(jobs.answer("fixture-owner", started.id, challenge, "123456"), "missing");
	assert.deepEqual(
		jobs.read("fixture-owner", started.id)?.trace[0].events.map(event => event.step),
		["sms_waiting", "answer_timeout"]
	);
});

test("bank credentials are encrypted by the ledger password and absent from workspace data", async () => {
	const folder = await mkdtemp(join(tmpdir(), "em-money-vault-test-"));
	const path = join(folder, "ledger.sqlite");
	const vault = openVault(path);
	try {
		const password = "fixture-ledger-verified";
		await vault.initialize(() => password);
		assert.equal(await vault.unlock("wrong-password"), undefined);
		const key = (await vault.unlock(password))!;
		const secret = "secret-only-in-test";
		vault.store(key, { line: { username: "fixture", password: secret } });
		assert.equal(vault.credentials(key).line?.password, secret);
		key.fill(0);
		let readSecret: string | undefined;
		let readSource: string | undefined;
		const app = await createApp({
			path,
			origin: "http://localhost:4317",
			configuredBanks: new Set(["line"]),
			password: () => {
				throw Error("ledger password must come from SQLite verifier");
			},
			readBank: async (source, verification) => {
				readSecret = verification?.credentials?.()?.password;
				readSource = source;
				return { status: "skipped", detail: "測試" };
			}
		});
		try {
			const login = await app.inject({ method: "POST", url: "/api/session", payload: { password } });
			assert.equal(login.statusCode, 200, login.body);
			const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
			const workspace = await app.inject({ url: "/api/workspace", headers });
			assert.equal(workspace.body.includes(secret), false);
			const job = await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload: { source: "line", authorize: true } });
			assert.equal(job.statusCode, 202);
			const state = await completedJob(app, headers, job.json().id);
			assert.equal(state.status, "done");
			assert.equal(readSecret, secret);
			assert.equal(readSource, "line");
		} finally {
			await app.close();
		}
		assert.equal((await readFile(path)).includes(secret), false);
		assert.equal((await readFile(path)).includes(password), false);
	} finally {
		vault.close();
		await rm(folder, { recursive: true, force: true });
	}
});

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
		workspace.data.ai = { provider: "codex", model: "fixture-model", effort: "low" };
		workspace.data.mcp = { url: "http://localhost:4317/mcp", enabled: true, permissions: ["record"] };
		assert.equal((await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: workspace })).statusCode, 200);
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

test("splits Cathay history without gaps and resolves periods in Taiwan time", () => {
	const now = new Date("2026-11-01T16:30:00Z");
	const all = cathayQueryRanges({ mode: "all" }, now);
	assert.equal(all.length, 8);
	assert.deepEqual(all[0], { start: "2019-01-01", end: "2019-12-31" });
	assert.deepEqual(all.at(-1), { start: "2026-01-01", end: "2026-11-02" });
	assert.deepEqual(cathayQueryRanges({ mode: "week" }, now), [{ start: "2026-11-02", end: "2026-11-02" }]);
	assert.deepEqual(cathayQueryRanges({ mode: "custom", start: "2024-02-29", end: "2025-01-02" }, now), [
		{ start: "2024-02-29", end: "2024-12-31" },
		{ start: "2025-01-01", end: "2025-01-02" }
	]);
	assert.equal(syncRangeSchema.safeParse({ mode: "custom", start: "2026-01-02", end: "2026-01-01" }).success, false);
	assert.equal(syncRangeSchema.safeParse({ mode: "custom", start: "2018-01-01", end: "2019-01-01" }).success, false);
});

test("forwards the selected bank import range through the sync job", async () => {
	let received: unknown;
	const app = await createApp({
		password: "fixture-only-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		configuredBanks: new Set(["cathay", "chinatrust"]),
		readBank: async (bank, _verification, _progress, range) => {
			received = { bank, range };
			return {
				statement: bankStatement({
					accounts: [
						{ key: "main", name: "主帳戶", currency: "TWD" },
						{ key: "sub", name: "子帳戶", currency: "TWD" }
					],
					transactions: []
				})
			};
		}
	});
	try {
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password: "fixture-only-password" } });
		const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
		const range = { mode: "custom", start: "2025-01-01", end: "2025-03-31" };
		const response = await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload: { source: "cathay", authorize: true, range } });
		assert.equal(response.statusCode, 202);
		assert.equal((await completedJob(app, headers, response.json().id)).result, "完成");
		assert.deepEqual(received, { bank: "cathay", range });
		const ctbc = await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload: { source: "chinatrust", authorize: true, range } });
		assert.equal(ctbc.statusCode, 202);
		assert.equal((await completedJob(app, headers, ctbc.json().id)).result, "完成");
		assert.deepEqual(received, { bank: "chinatrust", range });
		const invalid = await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload: { source: "cathay", range: { mode: "custom", start: "2018-01-01", end: "2019-01-01" } } });
		assert.equal(invalid.statusCode, 400);
	} finally {
		await app.close();
	}
});

test("keeps bank notes and enriches existing Cathay rows without changing their identity", () => {
	const grid = {
		headings: ["交易日期", "帳務日期", "說明", "提出", "存入", "餘額", "交易資訊", "備註"],
		rows: [["2026/11/25 12:10", "2026/11/25", "網銀轉帳", "350", "—", "1,000", "某銀行\n收款人姓名", "代購午餐"]]
	};
	const parsed = parseDepositTable(grid)![0];
	assert.deepEqual(parsed.bankFields, { 說明: "網銀轉帳", 交易資訊: "某銀行\n收款人姓名", 備註: "代購午餐" });
	const { bankFields, ...old } = parsed;
	const account = { key: "one", name: "主帳戶", currency: "TWD" };
	const original = bankStatement({ accounts: [account], transactions: [{ ...old, account: "one" }] });
	const base = importStatement(emptyWorkspace(), "cathay", original);
	base.data.transactions[0].status = "done";
	base.data.transactions[0].category = "餐飲";
	base.data.transactions[0].memo = "使用者自己的筆記";
	const enriched = bankStatement({ accounts: [account], transactions: [{ ...parsed, account: "one" }] });
	const updated = importStatement(base.data, "cathay", enriched);
	assert.equal(updated.added, 0);
	assert.equal(updated.updated, 1);
	assert.equal(updated.data.transactions[0].id, base.data.transactions[0].id);
	assert.equal(updated.data.transactions[0].name, "網銀轉帳 · 代購午餐");
	assert.equal(updated.data.transactions[0].status, "done");
	assert.equal(updated.data.transactions[0].category, "餐飲");
	assert.equal(updated.data.transactions[0].memo, "使用者自己的筆記");
	assert.ok(updated.data.transactions[0].raw?.includes("收款人姓名"));
	assert.equal(importStatement(updated.data, "cathay", enriched).duplicates, 1);
	updated.data.transactions[0].name = "我設定的交易名稱";
	const changed = structuredClone(enriched);
	changed.transactions[0].bankFields!["備註"] = "代購午餐（補記）";
	const renamed = importStatement(updated.data, "cathay", changed);
	assert.equal(renamed.added, 0);
	assert.equal(renamed.data.transactions[0].name, "我設定的交易名稱");
	const draft = structuredClone(renamed.data);
	draft.transactions[0].bankFields = { 備註: "自行改寫銀行資料" };
	assert.deepEqual(preserveSyncedData(renamed.data, draft).transactions[0].bankFields, renamed.data.transactions[0].bankFields);
});

test("keeps email device approval separate from SMS codes and scopes it to its owner", async () => {
	const jobs = createSyncJobs(async (_owner, _scope, verification, update) => {
		const answer = await verification("wise", step => update("wise", { step, at: Date.now() })).ask({ kind: "email" });
		assert.equal(answer, "approved");
		return { count: 0, result: "完成" };
	});
	try {
		const started = jobs.start("fixture-owner", { source: "wise", authorize: true });
		assert.ok(started?.status === "running");
		const challenge = started.challenges[0];
		assert.equal(challenge.kind, "email");
		assert.equal(jobs.answer("other-owner", started.id, challenge.id, "approved"), "missing");
		assert.equal(jobs.answer("fixture-owner", started.id, challenge.id, "123456"), "invalid");
		assert.equal(jobs.answer("fixture-owner", started.id, challenge.id, "approved"), "ok");
		await setTimeout(0);
		assert.equal(jobs.read("fixture-owner", started.id)?.status, "done");
		assert.deepEqual(
			jobs.read("fixture-owner", started.id)?.trace[0].events.map(event => event.step),
			["email_waiting", "answer_received"]
		);
	} finally {
		await jobs.close();
	}
});

test("accepts exactly six digits for email login codes and keeps approval replies separate", async () => {
	const jobs = createSyncJobs(async (_owner, _scope, verification, update) => {
		const answer = await verification("etherfi", step => update("etherfi", { step, at: Date.now() })).ask({ kind: "email_code" });
		assert.equal(answer, "654321");
		return { count: 0, result: "完成" };
	});
	try {
		const started = jobs.start("fixture-owner", { source: "etherfi", authorize: true });
		assert.ok(started?.status === "running");
		const challenge = started.challenges[0];
		assert.equal(challenge.kind, "email_code");
		for (const value of ["approved", "12345", "1234567", "ABCDEF"]) assert.equal(jobs.answer("fixture-owner", started.id, challenge.id, value), "invalid");
		assert.equal(jobs.answer("other-owner", started.id, challenge.id, "654321"), "missing");
		assert.equal(jobs.answer("fixture-owner", started.id, challenge.id, "654321"), "ok");
		await setTimeout(0);
		assert.equal(jobs.read("fixture-owner", started.id)?.status, "done");
		assert.deepEqual(
			jobs.read("fixture-owner", started.id)?.trace[0].events.map(event => event.step),
			["email_code_waiting", "answer_received"]
		);
	} finally {
		await jobs.close();
	}
});

test("parses source credentials without swallowing labels, links or adjacent sections", () => {
	const address = "0x" + "12".repeat(20);
	const parsed = parseCredentials(
		[
			"PayPal Username: paypal@example.test",
			"密碼: p@ss:word-1",
			"PayPal 報表說明：https://example.test/paypal",
			"",
			"Wise Username: wise@example.test",
			"**密碼**： `wise-password`",
			"Wise 報表說明：https://example.test/wise",
			"",
			"ether.fi Username: ether@example.test",
			"Password:",
			"#literal-password:with-labels*",
			"",
			"## Polymarket",
			"地址：" + address
		].join("\r\n")
	);
	assert.deepEqual(parsed.paypal, { username: "paypal@example.test", password: "p@ss:word-1" });
	assert.deepEqual(parsed.wise, { username: "wise@example.test", password: "wise-password" });
	assert.deepEqual(parsed.etherfi, { username: "ether@example.test", password: "#literal-password:with-labels*" });
	assert.deepEqual(parsed.polymarket, { address });
	assert.throws(() => parseCredentials("Wise\n密碼：\nPayPal Username: other@example.test"), /沒有內容/);
	assert.throws(() => parseCredentials("Wise\n密碼：first\n密碼：second"), /重複且內容不同/);
});

test("reauthorizes only selected sources together and persists their requested periods", async () => {
	const reads: string[] = [];
	const app = await createApp({
		password: "fixture-batch-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		configuredBanks: new Set(["paypal", "wise", "etherfi", "polymarket"]),
		readBank: async (bank, _verify, _step, range) => {
			reads.push(bank);
			assert.deepEqual(range, { mode: "all" });
			return { statement: bankStatement({ accounts: [{ key: "one", name: bank, currency: "USD" }], transactions: [] }) };
		}
	});
	try {
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password: "fixture-batch-password" } });
		const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
		for (const id of ["wise", "polymarket"]) await app.inject({ method: "POST", url: "/api/sources/" + id, headers, payload: { status: "off" } });
		for (const payload of [
			{ source: "wise", sources: ["paypal"], authorize: true },
			{ sources: ["wise", "wise"], authorize: true }
		])
			assert.equal((await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload })).statusCode, 400);
		const start = await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload: { sources: ["wise", "polymarket"], authorize: true, range: { mode: "all" } } });
		assert.equal(start.statusCode, 202, start.body);
		const done = await completedJob(app, headers, start.json().id);
		assert.equal(done.result, "完成");
		assert.deepEqual(reads, ["wise", "polymarket"]);
		const { data } = (await app.inject({ url: "/api/workspace", headers })).json();
		assert.deepEqual(
			data.runs[0].checks.map((c: { sourceId: string }) => c.sourceId),
			["wise", "polymarket"]
		);
		for (const check of data.runs[0].checks) {
			assert.ok(check.trace.every((e: { at: number }) => Number.isInteger(e.at)));
			assert.equal(check.trace[1].step, "range_requested");
			assert.equal(check.trace[1].evidence.observed, "全部可查紀錄（臺北時間）");
		}
		assert.ok(data.sources.filter((s: { id: string }) => ["wise", "polymarket"].includes(s.id)).every((s: { status: string }) => s.status === "ready"));
	} finally {
		await app.close();
	}
});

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

test("imports an existing ether.fi passkey into the encrypted vault without exposing key material", async () => {
	const { generateKeyPairSync } = await import("node:crypto");
	const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
	const passkey = {
		credentialId: "d548826e-79b4-db40-a3d8-11116f7e8349",
		keyType: "public-key",
		keyAlgorithm: "ECDSA",
		keyCurve: "P-256",
		keyValue: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
		rpId: "ether.fi",
		counter: "0",
		discoverable: "true",
		userHandle: Buffer.from("test-user").toString("base64url")
	};
	const credentials = parseCredentials(`ether.fi Username: test@example.invalid\n密碼: test-password\n\netherfi:\n${JSON.stringify(passkey, null, 2).replace(/\n}/, "\n          }")}`);
	assert.equal(credentials.etherfi?.passkey?.rpId, "ether.fi");
	assert.equal(credentials.etherfi?.passkey?.discoverable, true);
	assert.equal(credentials.etherfi?.username, "test@example.invalid");
	const paypal = { ...passkey, rpId: "www.paypal.com", userHandle: Buffer.alloc(88, 65).toString("base64url") };
	const both = parseCredentials(`PayPal Username: test@example.invalid\n${JSON.stringify(paypal, null, 2)}\netherfi:\n${JSON.stringify(passkey, null, 2)}`);
	assert.equal(both.paypal?.passkey?.rpId, "www.paypal.com");
	assert.equal(both.paypal?.passkey?.userHandle, paypal.userHandle);
	assert.equal(both.etherfi?.passkey?.rpId, "ether.fi");
	assert.throws(() => parseCredentials(`etherfi:\n${JSON.stringify({ ...passkey, rpId: "untrusted.invalid" }, null, 2)}`), /Passkey 匯出資料格式無效/);
	assert.throws(() => parseCredentials(`etherfi:\n${JSON.stringify({ ...passkey, keyValue: "invalid-private-key" }, null, 2)}`), /Passkey 匯出資料格式無效/);
	const vault = openVault(":memory:");
	await vault.initialize(() => "test-ledger-password");
	const key = await vault.unlock("test-ledger-password");
	assert.ok(key);
	try {
		vault.store(key, credentials);
		assert.deepEqual(vault.credentials(key), credentials);
	} finally {
		key.fill(0);
		vault.close();
	}
});

test("reads Wise transfer exports with account-side fees and original notes", async () => {
	const { parseReport } = await import("../src/sources/reports/digitalReports.ts");
	const csv =
		"ID,Status,Direction,Created on,Source fee amount,Source fee currency,Target fee amount,Target fee currency,Source name,Source amount (after fees),Source currency,Target name,Target amount (after fees),Target currency,Reference,Note\ntransfer-out,COMPLETED,OUT,2026-06-07 02:34:58,1.13,USD,0,USD,Me,563.87,USD,Friend,563.87,USD,Invoice A,Website\ntransfer-in,COMPLETED,IN,2026-06-06 19:42:06,0,EUR,0,USD,Client,500,EUR,Me,560,USD,Invoice B,Final payment";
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

test("keeps authenticator codes separate from SMS and approval prompts", async () => {
	const jobs = createSyncJobs(async (_owner, _scope, verification, update) => {
		const answer = await verification("paypal", step => update("paypal", { step, at: Date.now() })).ask({ kind: "totp" });
		assert.equal(answer, "123456");
		return { result: "完成", count: 0 };
	});
	try {
		const job = jobs.start("owner", { source: "paypal" });
		assert.ok(job?.status === "running");
		const prompt = job.challenges[0];
		assert.equal(prompt.kind, "totp");
		assert.equal(jobs.answer("other", job.id, prompt.id, "123456"), "missing");
		assert.equal(jobs.answer("owner", job.id, prompt.id, "approved"), "invalid");
		assert.equal(jobs.answer("owner", job.id, prompt.id, "12345"), "invalid");
		assert.equal(jobs.answer("owner", job.id, prompt.id, "123456"), "ok");
		await setTimeout(0);
		const saved = jobs.read("owner", job.id);
		assert.equal(saved?.status, "done");
		assert.equal(saved?.trace[0].events[0].step, "totp_waiting");
		assert.ok(!JSON.stringify(saved).includes("123456"));
	} finally {
		await jobs.close();
	}
});

test("binds official MCP authorization callbacks to a one-time state and hides authorization codes", async () => {
	const { awaitEtherfiAuthorization, completeEtherfiAuthorization } = await import("../src/sources/etherfi/oauth.ts");
	const controller = new AbortController();
	const authorization = awaitEtherfiAuthorization(controller.signal);
	const jobs = createSyncJobs(async (_owner, _scope, verification, update) => {
		const code = await verification("etherfi", step => update("etherfi", { step, at: Date.now() })).ask({
			kind: "oauth",
			url: "https://mcp.ether.fi/oauth2/authorize?state=" + authorization.state,
			completion: authorization.completion
		});
		assert.equal(code, "private-authorization-code");
		return { result: "完成", count: 0 };
	});
	try {
		const started = jobs.start("owner", { source: "etherfi" });
		assert.ok(started?.status === "running");
		assert.equal(started.challenges[0].kind, "oauth");
		assert.equal(jobs.answer("owner", started.id, started.challenges[0].id, "approved"), "invalid");
		assert.equal(completeEtherfiAuthorization("unrecognized-state", "private-authorization-code"), false);
		assert.equal(completeEtherfiAuthorization(authorization.state, "private-authorization-code"), true);
		assert.equal(completeEtherfiAuthorization(authorization.state, "private-authorization-code"), false);
		await setTimeout(0);
		const completed = jobs.read("owner", started.id);
		assert.equal(completed?.status, "done");
		assert.ok(!JSON.stringify(completed).includes("private-authorization-code"));
	} finally {
		controller.abort();
		await jobs.close();
	}
});

test("accepts a valid cross-site OAuth callback while rejecting unknown and replayed states", async () => {
	const { awaitEtherfiAuthorization } = await import("../src/sources/etherfi/oauth.ts");
	const controller = new AbortController();
	const pending = awaitEtherfiAuthorization(controller.signal);
	const app = await createApp({
		path: ":memory:",
		password: () => "fixture-password-at-least-twelve",
		origin: "http://127.0.0.1:4317",
		configuredBanks: new Set(),
		readBank: async () => ({ status: "skipped", detail: "unused" })
	});
	try {
		const url = `/api/oauth/etherfi/callback?state=${pending.state}&code=fixture-auth-code`;
		const headers = { origin: "https://www.ether.fi", "sec-fetch-site": "cross-site" };
		const response = await app.inject({ url, headers });
		assert.equal(response.statusCode, 200);
		assert.equal(await pending.completion, "fixture-auth-code");
		assert.ok(!response.body.includes("fixture-auth-code"));
		assert.equal((await app.inject({ url, headers })).statusCode, 400);
		assert.equal((await app.inject({ url: "/api/workspace", headers })).statusCode, 403);
	} finally {
		controller.abort();
		await app.close();
	}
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

test("unlocks saved MCP credentials for unattended sync and preserves refreshed tokens", async () => {
	const { openWorkspace } = await import("../src/storage/database.ts");
	const directory = await mkdtemp(join(tmpdir(), "money-mcp-background-"));
	const path = join(directory, "ledger.sqlite");
	const password = "fixture-password-for-schedule";
	const vault = openVault(path);
	await vault.initialize(() => password);
	const key = await vault.unlock(password);
	assert.ok(key);
	try {
		vault.store(key, { etherfi: { mcp: { tokens: { access_token: "fixture-token", token_type: "Bearer" } } } });
	} finally {
		key.fill(0);
		vault.close();
	}
	const initial = emptyWorkspace();
	initial.sources = initial.sources.map(source => (source.id === "etherfi" ? { ...source, status: "ready" } : source));
	const db = openWorkspace(path, initial);
	db.close();
	let readToken = "";
	const app = await createApp({
		path,
		origin: "http://127.0.0.1:4317",
		configuredBanks: new Set(["etherfi"]),
		readBank: async (_bank, verification) => {
			readToken = String(verification?.credentials?.()?.mcp?.tokens?.access_token ?? "");
			verification?.saveCredentials?.({ mcp: { tokens: { access_token: "refreshed-fixture-token", token_type: "Bearer" } } });
			return { statement: bankStatement({ accounts: [{ key: "USD", name: "Cash", currency: "USD" }], transactions: [] }) };
		}
	});
	try {
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password } });
		const cookie = String(login.headers["set-cookie"]).split(";")[0];
		const headers = { cookie };
		const first = await app.inject({ method: "POST", url: "/api/sync", headers, payload: { source: "etherfi" } });
		assert.equal(first.statusCode, 200);
		assert.equal(readToken, "fixture-token");
		await app.inject({ method: "POST", url: "/api/sync", headers, payload: { source: "etherfi" } });
		assert.equal(readToken, "refreshed-fixture-token");
	} finally {
		await app.close();
		await rm(directory, { recursive: true, force: true });
	}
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

test("generates TOTP using RFC 6238 vectors and keeps provider OTPauth values in the encrypted vault", async () => {
	const { generateTotp, validOtpauth } = await import("../src/lib/totp.ts");
	const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
	const uri = `otpauth://totp/PayPal:fixture?secret=${secret}&issuer=PayPal&digits=8`;
	for (const [seconds, expected] of [
		[59, "94287082"],
		[1111111109, "07081804"],
		[1111111111, "14050471"],
		[1234567890, "89005924"],
		[2000000000, "69279037"],
		[20000000000, "65353130"]
	] as const)
		assert.equal(generateTotp(uri, seconds * 1000).code, expected);
	assert.equal(generateTotp(uri.replace("digits=8", "digits=6"), 59000).code, "287082");
	assert.equal(generateTotp(uri, 59000).validUntil, 60000);
	assert.equal(validOtpauth(uri.replace("totp/", "hotp/")), false);
	assert.equal(validOtpauth(uri + "&secret=duplicate"), false);
	assert.equal(validOtpauth(uri.replace("digits=8", "digits=7")), false);
	const wise = uri.replaceAll("PayPal", "Wise");
	const parsed = parseCredentials(`PayPal Username: paypal@example.test\n密碼: paypal-password\nPayPal 驗證器：${uri}\nWise Username: wise@example.test\n密碼: wise-password\n${wise}`);
	assert.equal(parsed.paypal?.otpauth, uri);
	assert.equal(parsed.wise?.otpauth, wise);
	assert.equal(parsed.paypal?.password, "paypal-password");
	const vault = openVault(":memory:");
	await vault.initialize(() => "fixture-ledger-password");
	const key = await vault.unlock("fixture-ledger-password");
	assert.ok(key);
	try {
		vault.store(key, parsed);
		assert.deepEqual(vault.credentials(key), parsed);
	} finally {
		key.fill(0);
		vault.close();
	}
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

test("preserves PayPal EUR and JPY, ignores refused funding and identifies card withdrawals", async () => {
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
			["USD", -500, "transfer"]
		]
	);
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

test("recognizes Cathay informational announcements without dismissing authentication failures", async () => {
	const { isCathayInformationalNotice } = await import("../src/sources/banks/cathayNotices.ts");
	assert.equal(isCathayInformationalNotice("系統維護公告", "2026/11/29(日)00:00~04:00進行系統維護作業，屆時CUBE網銀將暫停所有服務。"), true);
	assert.equal(isCathayInformationalNotice("重要通知", "服務功能調整公告，請參閱說明。"), true);
	assert.equal(isCathayInformationalNotice("貼心提醒", "密碼錯誤，剩餘 2 次。"), false);
	assert.equal(isCathayInformationalNotice("重要通知", "帳戶已鎖定，請聯繫客服。"), false);
	assert.equal(isCathayInformationalNotice("登入兩步驟驗證", "請輸入簡訊驗證碼。"), false);
	assert.equal(isCathayInformationalNotice("確認轉帳", "確認本次轉帳。"), false);
});

test("deletes downloaded reports after successful reads and read or format failures", async () => {
	const { writeFile, access } = await import("node:fs/promises");
	const { readDownloadedCsv } = await import("../src/sources/browser/downloads.ts");
	const dir = await mkdtemp(join(tmpdir(), "money-report-cleanup-"));
	try {
		for (const mode of ["valid", "wrong-format", "read-failure", "download-failure"] as const) {
			const path = join(dir, mode);
			await writeFile(path, "date,net\n2026-11-26,10");
			let deleted = false;
			const file = {
				suggestedFilename: () => (mode === "wrong-format" ? "report.pdf" : "report.CSV"),
				failure: async () => (mode === "download-failure" ? "cancelled" : null),
				path: async () => (mode === "read-failure" ? path + "-missing" : path),
				delete: async () => {
					await rm(path, { force: true });
					deleted = true;
				}
			};
			if (mode === "valid") assert.equal(await readDownloadedCsv(file), "date,net\n2026-11-26,10");
			else await assert.rejects(readDownloadedCsv(file));
			assert.equal(deleted, true);
			await assert.rejects(access(path));
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("clears CAPTCHA image bytes on answer, cancellation and timeout", async t => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
	for (const mode of ["answer", "cancel", "timeout"]) {
		const image = Buffer.from("fixture-image");
		const jobs = createSyncJobs(async (_owner, _scope, verification) => {
			await verification("post", () => {}).ask({ kind: "image", image });
			return { count: 0, result: "完成" };
		});
		const job = jobs.start("owner", { source: "post" })!;
		assert.equal(job.status, "running");
		if (job.status !== "running") throw Error("Missing challenge");
		const challenge = job.challenges[0].id;
		assert.equal(jobs.image("owner", job.id, challenge), image);
		if (mode === "answer") assert.equal(jobs.answer("owner", job.id, challenge, "1234"), "ok");
		else if (mode === "cancel") jobs.cancel("owner");
		else t.mock.timers.tick(90000);
		await jobs.close();
		assert.equal(
			image.every(value => value === 0),
			true
		);
		assert.equal(jobs.image("owner", job.id, challenge), undefined);
	}
});

test("keeps Ubuntu bank Chrome on a virtual display and local sync in background mode", async () => {
	const { bankChromeArguments } = await import("../src/sources/browser/chrome.ts");
	assert.equal(bankChromeArguments("/fixture/profile", 9222, true, "darwin").includes("--headless=new"), true);
	assert.equal(bankChromeArguments("/fixture/profile", 9222, false, "darwin").includes("--headless=new"), false);
	assert.equal(
		bankChromeArguments("/fixture/profile", 9222, true, "linux").some(arg => arg.startsWith("--headless")),
		false
	);
	assert.ok(bankChromeArguments("/fixture/profile", 9222, true, "linux").includes("--remote-debugging-address=127.0.0.1"));
});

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
		state.data.transactions.push(result.row);
		state.data.flowCases = [result.flow];
		let response = await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: state });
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
	const food = applyRule(row, [{ id: "family", keyword: "FAMILY", name: "全家便利商店", category: "餐飲", meal: "早餐", subcategory: "早餐" }]);
	assert.equal(food.name, "全家便利商店");
	assert.equal(food.meal, "晚餐");
	assert.equal(food.subcategory, "晚餐");
	const rail = applyRule({ ...row, name: "台鐵", meal: undefined }, [{ id: "rail", keyword: "台鐵", name: "台灣鐵路", category: "交通", subcategory: "火車" }]);
	assert.equal(rail.subcategory, "火車");
	assert.equal(rail.meal, undefined);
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
	assert.equal(result.transactions[3].meal, "晚餐");
	assert.equal(result.transactions[3].subcategory, "晚餐");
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

test("recovers old bank account numbers only when the stored account identity verifies them", async () => {
	const { createHash } = await import("node:crypto");
	const { recoverAccountNumbers } = await import("../src/workspace/accountNumbers.ts");
	const number = "00650990000764",
		key = createHash("sha256")
			.update("post-twd:" + number)
			.digest("hex");
	const id =
		"bank-" +
		createHash("sha256")
			.update(JSON.stringify(["post", key]))
			.digest("hex")
			.slice(0, 32);
	const data = emptyWorkspace();
	data.accounts = [
		{ id, name: "存簿 0764", type: "銀行帳戶", source: "post", currency: "TWD", balance: 10, tone: "blue" },
		{ id: "fake", name: "存簿 0764", type: "銀行帳戶", source: "post", currency: "TWD", balance: 10, tone: "blue" }
	];
	data.transactions = [{ id: "one", name: "轉帳", bankFields: { 備註: number }, date: "2026-11-26", amount: 10, account: "fake", kind: "expense", status: "pending" }];
	const recovered = recoverAccountNumbers(data);
	assert.equal(recovered.accounts[0].number, number);
	assert.equal(recovered.accounts[1].number, undefined);
	assert.equal(data.accounts[0].number, undefined);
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
	assert.equal(breakfast.subcategory, "早餐");
	assert.equal(breakfast.meal, "早餐");
	const generic = applyRule({ ...row, name: "連加*拉亞漢堡－其他分店" }, merged.rules);
	assert.equal(generic.meal, "晚餐");
	const drink = applyRule({ ...row, name: "連加＊交大－茶 原始分店名稱" }, merged.rules);
	assert.equal(drink.name, "連加＊交大－茶 原始分店名稱");
	assert.equal(drink.subcategory, "飲料");
	assert.equal(drink.meal, undefined);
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
		{ ...base, id: "deposit", name: "現金存款", kind: "income" },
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
	assert.equal(resolveSubcategory("餐飲", "auto", "12:00"), "午餐");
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
		assert.deepEqual(first.data.flowCases!.map(flowCode), ["T1", "T2"]);
		assert.equal(first.data.nextFlowNumber, 3);
		assert.deepEqual(first.data.transactions, data.transactions);
		const reordered = db.change(current => ({ ...current, nextFlowNumber: 1, flowCases: current.flowCases!.toReversed().map(f => ({ ...f, number: 99 })) }), first.revision)!;
		assert.deepEqual(reordered.data.flowCases!.map(flowCode), ["T2", "T1"]);
		assert.equal(reordered.data.nextFlowNumber, 3);
		assert.equal(
			db.change(current => current, first.revision),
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

test("guards API routes by the matched route, so percent-encoded paths cannot skip authentication", async () => {
	const app = await createApp({
		password: "fixture-only-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		workerToken: "w".repeat(32),
		configuredBanks: new Set(["line"]),
		readBank: async () => ({ status: "skipped", detail: "尚未設定" })
	});
	try {
		for (const url of ["/api/workspace", "/%61pi/workspace", "/ap%69/workspace", "/%61%70%69/workspace", "/api/%77orkspace"]) {
			assert.equal((await app.inject(url)).statusCode, 401, url);
			assert.equal((await app.inject({ method: "PUT", url, payload: { revision: 0, data: {} } })).statusCode, 401, url);
		}
		assert.equal((await app.inject({ method: "POST", url: "/%61pi/sync" })).statusCode, 401);
		assert.equal((await app.inject({ method: "POST", url: "/%61pi/connector-result/line", payload: {} })).statusCode, 401);
		assert.equal((await app.inject({ url: "/%61pi/workspace", headers: { origin: "https://evil.example" } })).statusCode, 403);
		assert.equal((await app.inject("/%61pi/health")).statusCode, 200);
	} finally {
		await app.close();
	}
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

test("accepts worker statements only for connected sources", async () => {
	const workerToken = "fixture-worker-token-with-32-characters";
	const app = await createApp({
		password: "fixture-only-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		workerToken,
		configuredBanks: new Set(["line"]),
		readBank: async () => ({ status: "skipped", detail: "測試" })
	});
	try {
		const send = (id: string) =>
			app.inject({
				method: "POST",
				url: `/api/connector-result/${id}`,
				headers: { authorization: `Bearer ${workerToken}` },
				payload: { accounts: [{ key: "checking", name: "銀行帳戶", currency: "TWD" }], transactions: [] }
			});
		assert.equal((await send("line")).statusCode, 200);
		assert.equal((await send("cathay")).statusCode, 409);
	} finally {
		await app.close();
	}
});
