// Bank website readers: deposit tables, Cathay, downloads and the bank browser.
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

test("keeps Ubuntu bank Chrome on a virtual display and local sync in background mode", async () => {
	const { bankChromeArguments } = await import("../src/sources/browser/chrome.ts");
	assert.equal(bankChromeArguments("/fixture/profile", 9222, true, "darwin").includes("--headless=new"), true);
	assert.equal(bankChromeArguments("/fixture/profile", 9222, false, "darwin").includes("--headless=new"), false);
	assert.equal(
		bankChromeArguments("/fixture/profile", 9222, true, "linux").some(arg => arg.startsWith("--headless")),
		false
	);
	assert.ok(bankChromeArguments("/fixture/profile", 9222, true, "linux").includes("--remote-debugging-address=127.0.0.1"));
	for (const platform of ["linux", "darwin"] as const) assert.ok(bankChromeArguments("/fixture/profile", 9222, true, platform).includes("--disable-blink-features=AutomationControlled"), platform);
});

test("CTBC rows take the statement API's posting date, and its time unless the bank booked them in a nightly batch", async () => {
	const { chinatrustTiming } = await import("../src/sources/banks/chinatrust.ts");
	const timing = chinatrustTiming([
		{ trnDtRaw: "20261029", actDtTm: "2026-10-29 10:05:20.798065", dbAmt: 4000, crAmt: 0, balanceAmt: "1,000", memo1: "現金提" },
		{ trnDtRaw: "20261024", actDtTm: "2026-10-24 22:50:00.221174", dbAmt: 0, crAmt: 2200, balanceAmt: "5,000", memo1: "現金" },
		{ trnDtRaw: "20261012", actDtTm: "2026-10-13 01:47:48.993566", dbAmt: 9297, crAmt: 0, balanceAmt: "100", memo1: "轉帳提" },
		{ trnDtRaw: "20261001", actDtTm: "2026-10-01 03:14:17.420796", dbAmt: 218, crAmt: 0, balanceAmt: "15,232", memo1: "簽帳卡" },
		{ trnDtRaw: "20261006", actDtTm: "2026-10-06 03:11:26.247512", dbAmt: 12, crAmt: 0, balanceAmt: "50", memo1: "轉帳提" },
		{ trnDtRaw: "20261006", actDtTm: "2026-10-06 09:11:26.252763", dbAmt: 12, crAmt: 0, balanceAmt: "50", memo1: "轉帳提" }
	]);
	assert.deepEqual(Object.fromEntries(timing), {
		"2026-10-29|-400000|100000": { time: "10:05" },
		"2026-10-24|220000|500000": { time: "22:50" },
		"2026-10-12|-929700|10000": { posted: "2026-10-13" },
		"2026-10-01|-21800|1523200": {}
	});
});

test("releases a Chrome profile lock left by a replaced container but keeps one held on this host", async () => {
	const { symlink } = await import("node:fs/promises");
	const { releaseStaleProfileLock } = await import("../src/sources/browser/chrome.ts");
	const directory = await mkdtemp(join(tmpdir(), "money-chrome-lock-"));
	try {
		const lock = (target: string) => symlink(target, join(directory, "SingletonLock"));
		await lock("e1a65187afda-304");
		await symlink("123", join(directory, "SingletonCookie"));
		assert.equal(await releaseStaleProfileLock(directory, "a9bf0c11d2e3", () => true), true, "another host");
		assert.equal(await readFile(join(directory, "SingletonCookie"), "utf8").catch(() => "gone"), "gone");
		await lock("a9bf0c11d2e3-77");
		assert.equal(await releaseStaleProfileLock(directory, "a9bf0c11d2e3", () => true), false, "live process on this host");
		assert.equal(await releaseStaleProfileLock(directory, "a9bf0c11d2e3", () => false), true, "process gone");
		assert.equal(await releaseStaleProfileLock(directory, "a9bf0c11d2e3", () => true), false, "no lock");
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});
