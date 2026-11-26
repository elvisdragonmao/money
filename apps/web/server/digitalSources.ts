import { parsePaypalReport, readPaypalReports } from "./paypalReports.ts";
import { readFile } from "node:fs/promises";
import Papa from "papaparse";
import type { Page } from "playwright-core";
import { z } from "zod";
import { currencies } from "../src/data/model.ts";
import { cathayQueryRanges, type SyncRange } from "../src/data/syncRange.ts";
import type { SyncStepReporter } from "../src/data/syncJob.ts";
import { continueBankVerification, loginAtBank, trustedBankUrl, unexpectedBankScreen } from "./bankLogin.ts";
import { bankNames, bankStatement, type BankOutcome, type BankStatement } from "./bankSync.ts";
import type { Verification } from "./syncJobs.ts";

export type ReportProvider = "paypal" | "wise" | "etherfi";
const dateFormatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" });
const activity = z.object({
	data: z.array(z.object({ type: z.string(), usdc_size: z.coerce.number(), timestamp: z.number(), transaction_hash: z.string() })),
	pagination: z.object({ has_more: z.boolean(), next_cursor: z.string().nullish() })
});
export async function readPolymarket(address: string | undefined, signal?: AbortSignal, progress?: SyncStepReporter, range: SyncRange = { mode: "all" }): Promise<BankOutcome> {
	if (!address) return { status: "error", detail: "尚未設定 Polymarket 公開錢包地址", requiresAuthorization: true };
	const url = new URL("https://data-api.polymarket.com/v2/activity");
	const selected = range.mode === "all" ? undefined : cathayQueryRanges(range);
	const start = selected ? Math.floor(Date.parse(selected[0].start + "T00:00:00+08:00") / 1000) : 1;
	const end = Math.min(Math.floor(Date.now() / 1000) + 1, selected ? Math.floor(Date.parse(selected.at(-1)!.end + "T23:59:59+08:00") / 1000) : Infinity);
	url.search = new URLSearchParams({ user: address, type: "DEPOSIT,WITHDRAWAL", exclude_deposits_withdrawals: "false", limit: "200", start: String(start), end: String(end) }).toString();
	progress?.("statement_query", { expected: "全部入金與出金、完整分頁", observed: `${selected ? selected[0].start : "全部歷史"} ～ ${dateFormatter.format(new Date(end * 1000))}` });
	const timeout = AbortSignal.timeout(20_000);
	const transactions: BankStatement["transactions"] = [];
	for (let page = 0; page < 25; page++) {
		const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: "error" });
		if (!response.ok) return { status: "error", detail: "Polymarket 公開活動查詢失敗" };
		const result = activity.parse(await response.json());
		for (const row of result.data) {
			if (row.type !== "DEPOSIT" && row.type !== "WITHDRAWAL") continue;
			const amount = Math.round(Math.abs(row.usdc_size) * 100);
			if (amount <= 0) continue;
			transactions.push({
				account: address.toLowerCase(),
				id: `${row.transaction_hash}:${row.type}`,
				date: dateFormatter.format(new Date(row.timestamp * 1000)),
				memo: row.type === "DEPOSIT" ? "Polymarket 入金" : "Polymarket 出金",
				amountMinor: row.type === "DEPOSIT" ? amount : -amount,
				kind: "transfer"
			});
		}
		progress?.("statement_loaded", { expected: "依游標讀取完整分頁", observed: `第 ${page + 1} 頁 ${result.data.length} 筆，累計 ${transactions.length} 筆入出金` });
		if (!result.pagination.has_more) {
			const dates = transactions.map(row => row.date).sort();
			progress?.("statement_verified", {
				expected: "分頁完成、交易日期範圍",
				observed: transactions.length ? `${transactions.length} 筆 · ${dates[0]} ～ ${dates.at(-1)}` : "查詢期間沒有入出金，分頁已完成"
			});
			return { statement: bankStatement({ accounts: [{ key: address.toLowerCase(), name: "Polymarket 資金", currency: "USDC", type: "投資" }], transactions }) };
		}
		const cursor = result.pagination.next_cursor;
		if (!cursor || cursor === url.searchParams.get("cursor")) break;
		url.searchParams.set("cursor", cursor);
	}
	return { status: "error", detail: "Polymarket 回傳的查詢分頁未完成" };
}

const accountCurrency = z.enum(currencies);
function rowDate(raw: string, dayFirst: boolean) {
	const iso = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s|T|$)/);
	if (iso) return z.iso.date().parse(`${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`);
	const separated = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s|$)/);
	if (!separated) throw new Error("無法辨識日期格式");
	const [, first, second, year] = separated;
	const [month, day] = dayFirst || Number(first) > 12 ? [second, first] : [first, second];
	return z.iso.date().parse(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`);
}

export function parseReport(provider: ReportProvider, contents: string): BankStatement {
	if (provider === "paypal") {
		const result = parsePaypalReport(contents);
		if (!result) throw new Error("PayPal 報表沒有已完成交易");
		return result;
	}
	const report = Papa.parse<Record<string, string>>(contents, {
		header: true,
		skipEmptyLines: "greedy",
		transformHeader: head => head.trim().toLowerCase()
	});
	if (report.errors.length) throw new Error("報表欄位格式有誤");
	const normalize = (input: string) => input.replace(/[\s,]/g, "").replace(/−/g, "-");
	const accounts = new Set<(typeof currencies)[number]>();
	const transactions: BankStatement["transactions"] = [];
	for (const row of report.data) {
		const get = (...keys: string[]) => keys.map(key => row[key]?.trim()).find(Boolean) ?? "";
		const status = get("status", "交易狀態", "狀態");
		if (/^(pending|cancelled|canceled|declined|failed|waiting|待處理|取消|失敗|待核准)$/i.test(status)) continue;
		const incoming = provider === "wise" && get("direction").toUpperCase() === "IN";
		const wiseExport = provider === "wise" && "source amount (after fees)" in row;
		const currencyText = (wiseExport ? get(incoming ? "target currency" : "source currency") : get("currency", "幣別", "貨幣", "fee currency", "source currency")).toUpperCase();
		const currency = accountCurrency.safeParse(currencyText);
		if (!currency.success) throw new Error("報表包含無法辨識或未支援的幣別");
		const type = get("direction", "type", "transaction type", "類型", "交易類型");
		const minorText = normalize(wiseExport ? get(incoming ? "target amount (after fees)" : "source amount (after fees)") : get("amount", "net amount", "金額", "淨額", "transaction amount"));
		if (!/^[+-]?\d+(?:\.\d+)?$/.test(minorText)) throw new Error("無法辨識報表的金額格式");
		let sign = minorText.startsWith("-") ? -1 : minorText.startsWith("+") ? 1 : 0;
		if (/^(in|incoming|credit|received|deposit|入金|收入|存入)$/i.test(type)) sign = 1;
		if (/^(out|outgoing|debit|sent|withdrawal|card purchase|card payment|spend|支出|出金)$/i.test(type)) sign = -1;
		if (!sign) throw new Error("報表缺少可以驗證的收支方向");
		let amountMinor = Math.round(Math.abs(Number(minorText)) * 100) * sign;
		if (wiseExport) {
			const feeText = normalize(get(incoming ? "target fee amount" : "source fee amount") || "0");
			const feeCurrency = get(incoming ? "target fee currency" : "source fee currency").toUpperCase();
			if (!/^\d+(?:\.\d+)?$/.test(feeText) || (Number(feeText) && feeCurrency !== currencyText)) throw new Error("Wise 手續費幣別或金額無法核對");
			amountMinor -= Math.round(Number(feeText) * 100);
		}
		if (!amountMinor) continue;
		const date = rowDate(get("date", "date/time", "created on", "created", "transaction date", "日期", "時間"), provider === "wise");
		const primary = (wiseExport ? get(incoming ? "source name" : "target name") : get("name", "description", "merchant", "merchant name", "recipient", "target name", "名稱", "交易說明")) || type || bankNames[provider];
		const notes = [...new Set([get("reference"), get("note")].filter(Boolean))].join(" · ");
		accounts.add(currency.data);
		transactions.push({
			account: currency.data,
			id: get("transaction id", "transfer id", "id", "交易編號", "交易序號") || undefined,
			date,
			posted: date,
			bankFields: { ...Object.fromEntries(Object.entries(row).filter(([key, value]) => key.length <= 40 && value?.trim()).map(([key, value]) => [key, value.slice(0, 2000)])), 說明: primary.slice(0, 500), ...(notes ? { 備註: notes.slice(0, 1500) } : {}) },
			memo: [primary, notes].filter(Boolean).join(" · ").slice(0, 500),
			amountMinor
		});
	}
	if (!accounts.size) throw new Error("報表沒有已支援幣別的明細");
	return bankStatement({ accounts: [...accounts].map(currency => ({ key: currency, name: `${bankNames[provider]} ${currency}`, currency, type: "電子支付" })), transactions });
}

export async function readDigitalReport(page: Page, provider: ReportProvider, verification?: Verification, progress?: SyncStepReporter, range: SyncRange = { mode: "all" }): Promise<BankOutcome> {
	if (provider === "wise") return readWiseReport(page, verification, progress, range);
	if (!trustedBankUrl(provider, page.url())) return { status: "error", detail: "網站導向未驗證的網址" };
	const login = page.locator("input[type=password]:visible, input[type=email]:visible, input[name=email]:visible, #email:visible");
	const reportAccess = page.getByRole("link", { name: /^(Transactions|交易活動|交易記錄|交易紀錄|Reports|報表)$/i }).filter({ visible: true });
	const exportButton = page.getByRole("button", { name: /^(Export|匯出|下載報表|下載交易紀錄)$/i }).filter({ visible: true });
	const entry = provider === "paypal" ? "https://www.paypal.com/reports/accountStatements" : provider === "etherfi" ? "https://www.ether.fi/app/cash/transaction-history" : undefined;
	if (entry && new URL(page.url()).pathname !== new URL(entry).pathname && !(await login.count())) await page.goto(entry, { waitUntil: "domcontentloaded", timeout: 15_000 });
	if (provider === "paypal") {
		progress?.("login_form_waiting", { expected: "Passkey 登入完成，或載入遮罩關閉、登入欄位可操作", observed: "等待 PayPal 完成登入方式選擇" });
		await page.waitForFunction(() => {
			const password = document.querySelector<HTMLInputElement>("#password");
			if (!password || !password.getClientRects().length) return true;
			const masks = [...document.querySelectorAll(".transitioning.spinner,.transitioning.spinnerWithLockIcon")];
			return !masks.some(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden") && !password.disabled;
		}, undefined, { timeout: 60000 });
		progress?.("login_form_ready", { expected: "登入頁就緒或已進入帳務頁面", observed: "PayPal 已結束登入方式選擇" });
	}
	await login
		.first()
		.or(exportButton.first())
		.or(reportAccess.first())
		.first()
		.waitFor({ timeout: 10_000 })
		.catch(() => {});
	if ((await login.count()) || (provider === "etherfi" && (await page.getByRole("button", { name: /^(Get Started|立即開始|Log in with Passkey)$/ }).isVisible()))) {
		const credentials = verification?.credentials?.();
		if (!credentials || !verification) return { status: "error", detail: "需先提供此來源的登入資料", requiresAuthorization: true };
		if (!(await loginAtBank(page, provider, credentials, verification))) {
			await unexpectedBankScreen(page, progress, `${bankNames[provider]} 登入驗證完成`);
			return { status: "error", detail: "此來源的登入驗證尚未完成", requiresAuthorization: true };
		}
		await page
			.locator('input[autocomplete="one-time-code"]:visible')
			.first()
			.or(reportAccess.first())
			.or(exportButton.first())
			.first()
			.waitFor({ timeout: 10_000 })
			.catch(() => {});
		if (!(await continueBankVerification(page, provider, verification))) return { status: "error", detail: "銀行登入或裝置驗證未完成" };
		if (entry && !(await login.count())) await page.goto(entry, { waitUntil: "domcontentloaded", timeout: 15_000 });
	}
	if (await login.count()) {
		await unexpectedBankScreen(page, progress, `${bankNames[provider]} 登入成功後的交易活動或報表頁`);
		return { status: "error", detail: "此來源的網頁登入尚未完成", requiresAuthorization: true };
	}
	if (provider === "paypal") return readPaypalReports(page, verification, progress, range);
	progress?.("report_read");
	if ((await reportAccess.count()) === 1 && !(await exportButton.count())) await reportAccess.click({ timeout: 6000 });
	if (!trustedBankUrl(provider, page.url())) return { status: "error", detail: "網站導向未驗證的網址" };
	if ((await exportButton.count()) === 1) await exportButton.click({ timeout: 6000 });
	const csv = page
		.getByRole("button", { name: /^(CSV|Download CSV|下載 CSV|CSV 格式)$/i })
		.or(page.getByRole("link", { name: /^(CSV|Download CSV|下載 CSV|CSV 格式)$/i }))
		.filter({ visible: true });
	await csv
		.first()
		.waitFor({ timeout: 8000 })
		.catch(() => {});
	if ((await csv.count()) !== 1) {
		await unexpectedBankScreen(page, progress, "CSV、Download CSV 或下載 CSV");
		return { status: "error", detail: "未找到可直接下載的官方 CSV 明細" };
	}
	const download = page.waitForEvent("download", { timeout: 145_000 }).catch(() => undefined);
	await csv.click({ timeout: 7000 });
	const next = await Promise.race([
		download.then(file => ({ file })),
		page
			.locator('input[autocomplete="one-time-code"]:visible, input[name*="otp" i]:visible, input[placeholder*="簡訊驗證碼"]:visible')
			.first()
			.waitFor({ timeout: 10_000 })
			.then(
				() => ({}),
				() => ({})
			)
	]);
	let file = "file" in next ? next.file : undefined;
	if (!file) {
		if (verification && !(await continueBankVerification(page, provider, verification))) return { status: "error", detail: "官方報表驗證尚未完成" };
		file = await Promise.race([download, new Promise<undefined>(resolve => setTimeout(resolve, 14_000))]);
	}
	if (!file || !/\.csv$/i.test(file.suggestedFilename())) return { status: "error", detail: "沒有收到官方 CSV 明細" };
	const statement = parseReport(provider, await readFile(await file.path(), "utf8"));
	const dates = statement.transactions.map(row => row.date).sort();
	progress?.("statement_period", { expected: "官方報表的實際交易日期與筆數", observed: `${dates[0]} ～ ${dates.at(-1)} · ${statement.transactions.length} 筆` });
	return { statement };
}

async function readWiseReport(page: Page, verification: Verification | undefined, progress: SyncStepReporter | undefined, range: SyncRange): Promise<BankOutcome> {
	if (!trustedBankUrl("wise", page.url())) return { status: "error", detail: "Wise 網址不符" };
	const transactions = page.getByRole("link", { name: "Transactions", exact: true });
	const back = page.getByRole("button", { name: "Log back in", exact: true });
	const password = page.locator("input[type=password]:visible");
	await back.or(password).or(page.locator("input[type=email]:visible")).or(transactions).first().waitFor({ timeout: 20000 });
	if (await back.isVisible()) {
		progress?.("login_confirmed", { expected: "Welcome back、Log back in", observed: "已選擇 Wise 記住的帳戶，接著驗證密碼" });
		await back.click();
		await password.waitFor({ timeout: 12000 });
	}
	if (!(await transactions.isVisible())) {
		const credentials = verification?.credentials?.();
		if (!verification || !credentials || !(await loginAtBank(page, "wise", credentials, verification))) return { status: "error", detail: "Wise 登入尚未完成", requiresAuthorization: true };
		await page.getByRole("heading").filter({ hasText: /Check your|Choose a verification|We just sent/ }).or(transactions).first().waitFor({ timeout: 20000 }).catch(() => {});
		if (!(await continueBankVerification(page, "wise", verification))) return { status: "error", detail: "Wise 驗證尚未完成", requiresAuthorization: true };
	}
	await transactions.waitFor({ timeout: 20000 });
	progress?.("login_ready", { expected: "Transactions", observed: "已進入 Wise 帳務頁面" });
	await transactions.click();
	const exportButton = page.getByRole("button", { name: "Export", exact: true });
	await exportButton.click();
	const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Export transactions", exact: true }) });
	await dialog.waitFor({ timeout: 10000 });
	const limit = dialog.getByText("Export up to 10,000 transactions from the past year based on your current filters.", { exact: true });
	await limit.waitFor();
	progress?.("statement_query", { expected: "Export transactions、CSV、官方匯出範圍", observed: "Wise 官方 CSV：過去一年、最多 10,000 筆。較早歷史需另行匯入；本次再依所選期間篩選。" });
	await dialog.locator("label").filter({ hasText: /^CSV$/ }).click();
	if (!(await dialog.getByRole("radio", { name: "CSV", exact: true }).isChecked())) throw new Error("CSV 未選取");
	const downloaded = page.waitForEvent("download", { timeout: 300000 }).catch(() => undefined);
	await dialog.getByRole("button", { name: "Export", exact: true }).click();
	const verificationPage = page.getByRole("heading", { name: /^(We just sent you an SMS|Check your authenticator app|Choose a verification method|Check your email)$/ });
	const first = await Promise.race([downloaded.then(file => ({ file })), verificationPage.waitFor({ timeout: 60000 }).then(() => ({ file: undefined }), () => ({ file: undefined }))]);
	if (!first.file && verification && !(await continueBankVerification(page, "wise", verification))) return { status: "error", detail: "Wise 報表驗證未完成" };
	const file = first.file ?? await Promise.race([downloaded, new Promise<undefined>(resolve => setTimeout(resolve, 30000))]);
	if (!file || !/\.csv$/i.test(file.suggestedFilename())) return { status: "error", detail: "尚未收到 Wise 官方 CSV" };
	const statement = parseReport("wise", await readFile(await file.path(), "utf8"));
	if (statement.transactions.length >= 10000) return { status: "error", detail: "Wise 報表已達 10,000 筆上限，需縮小期間以確認完整性" };
	const dates = statement.transactions.map(row => row.date).sort();
	progress?.("statement_period", { expected: "Wise CSV 實際交易日期與筆數", observed: `${dates[0]} ～ ${dates.at(-1)} · ${dates.length} 筆` });
	if (range.mode !== "all") {
		const spans = cathayQueryRanges(range);
		statement.transactions = statement.transactions.filter(row => row.date >= spans[0].start && row.date <= spans.at(-1)!.end);
	}
	return { statement };
}
