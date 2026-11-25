import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "./app.ts";
import { bankStatement } from "./bankSync.ts";
import { parseDepositTable } from "./browserBanks.ts";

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
		for (const added of [1, 0]) {
			const sync = await app.inject({ method: "POST", url: "/api/sync", headers, payload: {} });
			assert.equal(sync.statusCode, 200, sync.body);
			assert.equal(sync.json().data.runs[0].count, added);
		}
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
