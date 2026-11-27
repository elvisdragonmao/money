// API routes, login sessions, sync jobs and verification prompts.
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
		// Undoing the sync from the copy loaded before it touches rows the sync changed.
		const stale = await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: { revision: beforeSync.revision, changes: diffWorkspace(synced.data, beforeSync.data) } });
		assert.equal(stale.statusCode, 409);

		const loaded = structuredClone(synced.data);
		const account = synced.data.accounts.find((item: { source?: string }) => item.source === "line");
		account.balance = 0;
		synced.data.transactions[0].amount = 1;
		synced.data.transactions[0].category = "餐飲";
		const save = await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: { revision: synced.revision, changes: diffWorkspace(loaded, synced.data) } });
		assert.equal(save.statusCode, 200, save.body);
		const saved = (await app.inject({ url: "/api/workspace", headers })).json();
		assert.equal(saved.data.accounts.find((item: { source?: string }) => item.source === "line").balance, 750);
		assert.equal(saved.data.transactions[0].amount, 55);
		assert.equal(saved.data.transactions[0].category, "餐飲");
		assert.equal((await post("/api/sources/line", { status: "off" })).statusCode, 200);
		assert.equal((await post("/api/sync/jobs", { source: "line" })).statusCode, 409);
		assert.equal((await post("/api/sync")).statusCode, 409);
		await app.inject({ method: "DELETE", url: "/api/session", headers });
		assert.equal((await app.inject({ url: "/api/workspace", headers })).statusCode, 401);
	} finally {
		await app.close();
	}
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
