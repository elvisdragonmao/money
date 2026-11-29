import { paypalCancelledStatus, paypalFundingType } from "./paypalTypes.ts";
import { readDownloadedCsv } from "../browser/downloads.ts";
import { setTimeout } from "node:timers/promises";
import Papa from "papaparse";
import type { Page, Locator } from "playwright-core";
import { currencies } from "@em-money/core/model";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { bankStatement, type BankStatement, type BankOutcome } from "../../sync/statement.ts";
import { trustedBankUrl, unexpectedBankScreen } from "../browser/login.ts";
import type { Verification } from "../../sync/jobs.ts";

const todayAt = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export function paypalQueryRanges(range: SyncRange, now = new Date()) {
	const today = todayAt(now);
	const year = Number(today.slice(0, 4)) - 7;
	// A leap-day anniversary falls on the last day of February in a non-leap year.
	const anniversary = new Date(`${year}-${today.slice(5)}T00:00:00Z`);
	if (anniversary.getUTCMonth() + 1 !== Number(today.slice(5, 7))) anniversary.setUTCDate(0);
	// PayPal rejects the anniversary itself; its UI accepts the following day.
	anniversary.setUTCDate(anniversary.getUTCDate() + 1);
	const earliest = anniversary.toISOString().slice(0, 10);
	const selected = cathayQueryRanges(range, now);
	const start = [selected[0].start, earliest].sort().at(-1)!;
	const end = selected.at(-1)!.end;
	if (end < start) throw new Error("PayPal 僅提供近 7 年報表，所選期間已超出範圍");
	return cathayQueryRanges({ mode: "custom", start, end }, now);
}

export function consolidatePaypalTransactions(rows: BankStatement["transactions"]): BankStatement["transactions"] {
	const groups = new Map<string, BankStatement["transactions"]>();
	for (const row of rows) {
		if (!row.id) throw new Error("PayPal 明細缺少交易編號");
		const key = JSON.stringify([row.account, row.id]);
		const group = groups.get(key) ?? [];
		group.push(row);
		groups.set(key, group);
	}
	return [...groups.values()].map(group => {
		if (group.length === 1) return group[0];
		const originalValue = group.find(row => !row.cancelled && row.amountMinor !== 0) ?? group.find(row => row.amountMinor !== 0) ?? group[0];
		if (
			group.some(row =>
				row.cancelled ? row.amountMinor !== 0 && Math.abs(row.amountMinor) !== Math.abs(originalValue.amountMinor) : row.amountMinor !== originalValue.amountMinor || row.kind !== originalValue.kind
			)
		)
			throw new Error("PayPal 同一交易 ID 的金額或類型不一致");
		const sorted = group.toSorted(
			(a, b) =>
				`${a.bankFields?.["狀態更新日期"] ?? a.date} ${a.time ?? ""}`.localeCompare(`${b.bankFields?.["狀態更新日期"] ?? b.date} ${b.time ?? ""}`) || Number(!!a.cancelled) - Number(!!b.cancelled)
		);
		const latest = sorted.at(-1)!;
		const original = group.toSorted((a, b) => `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`))[0];
		const history = [...new Set(sorted.flatMap(row => row.bankFields?.["交易狀態歷程"]?.split(" · ") ?? [`${row.date} ${row.bankFields?.["狀態"] ?? row.bankFields?.status ?? ""}`]))].join(" · ");
		return {
			...latest,
			amountMinor: originalValue.amountMinor,
			kind: originalValue.kind,
			date: original.date,
			posted: original.posted,
			time: original.time,
			bankFields: { ...latest.bankFields, 原始交易日期: original.date, 狀態更新日期: latest.bankFields?.["狀態更新日期"] ?? latest.date, 交易狀態歷程: history.slice(0, 2000) }
		};
	});
}

export function parsePaypalReport(contents: string): BankStatement | undefined {
	const parsed = Papa.parse<Record<string, string>>(contents, { header: true, skipEmptyLines: "greedy", transformHeader: h => h.trim().toLowerCase() });
	if (parsed.errors.length) throw new Error("PayPal CSV 欄位格式有誤");
	const fields = parsed.meta.fields ?? [];
	for (const aliases of [
		["日期", "date"],
		["交易 id", "transaction id"],
		["淨額", "net"],
		["幣別", "currency"],
		["狀態", "status"]
	]) {
		if (!aliases.some(key => fields.includes(key))) throw new Error("PayPal CSV 缺少必要欄位");
	}
	const transactions: BankStatement["transactions"] = [];
	const accounts = new Map<string, BankStatement["accounts"][number]>();
	const balanceDates = new Map<string, string>();
	for (const row of parsed.data) {
		const get = (...keys: string[]) => keys.map(key => row[key]?.trim()).find(Boolean) ?? "";
		const status = get("狀態", "status");
		const cancelled = paypalCancelledStatus(status);
		if (/^(pending|placed|removed|待處理|已放置|已移除)$/i.test(status)) continue;
		if (!cancelled && !/^(completed|cleared|refunded|partially refunded|已完成|已清算|已退款|部分退款|已部分退款)$/i.test(status))
			throw new Error(`PayPal 出現未處理的交易狀態：${status.slice(0, 40)}`);
		const currency = get("幣別", "currency").toUpperCase();
		if (!(currencies as readonly string[]).includes(currency)) throw new Error(`PayPal 報表包含未支援幣別：${currency.slice(0, 8)}`);
		const number = (raw: string) => {
			const normalized = raw.replace(/[\s,]/g, "").replace(/−/g, "-");
			if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized) || !Number.isSafeInteger(Math.round(Number(normalized) * 100))) throw new Error("PayPal 金額格式無法核對");
			return Math.round(Number(normalized) * 100);
		};
		const amountMinor = number(get("淨額", "net"));
		const dateText = get("日期", "date");
		const iso = dateText.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
		const us = dateText.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
		const date = iso ? `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}` : us ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : dateText;
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date + "T00:00:00Z").toISOString().slice(0, 10) !== date) throw new Error("PayPal 日期格式無法核對");
		const time = get("時間", "time").match(/^(\d{2}:\d{2}):\d{2}$/)?.[1];
		const type = get("類型", "type");
		const primary = get("名稱", "name") || get("商品標題", "item title") || type;
		const notes = [...new Set([get("商品標題", "item title"), get("主旨", "subject"), get("附註", "note")].filter(value => value && value !== primary))].join(" · ");
		const id = get("交易 id", "transaction id");
		if (!id || !primary) throw new Error("PayPal 明細缺少交易編號或名稱");
		if (!accounts.has(currency)) accounts.set(currency, { key: currency, name: `PayPal ${currency}`, currency: currency as (typeof currencies)[number], type: "電子支付" });
		const balance = get("餘額", "balance");
		const timestamp = `${date} ${get("時間", "time")}`;
		if (balance && (!balanceDates.has(currency) || timestamp >= balanceDates.get(currency)!)) {
			accounts.get(currency)!.balanceMinor = number(balance);
			balanceDates.set(currency, timestamp);
		}
		if (!amountMinor && !cancelled) continue;
		const transfer = paypalFundingType(type);
		transactions.push({
			account: currency,
			id,
			date,
			posted: date,
			time,
			amountMinor,
			...(cancelled ? { cancelled: true } : {}),
			...(transfer ? { kind: "transfer" as const } : {}),
			memo: [primary, notes].filter(Boolean).join(" · ").slice(0, 500),
			bankFields: {
				...Object.fromEntries(
					Object.entries(row)
						.filter(([key, value]) => key.length <= 40 && value?.trim())
						.map(([key, value]) => [key, value.slice(0, 2000)])
				),
				說明: primary.slice(0, 500),
				...(notes ? { 備註: notes.slice(0, 1500) } : {})
			}
		});
	}
	return accounts.size ? bankStatement({ accounts: [...accounts.values()], transactions: consolidatePaypalTransactions(transactions) }) : undefined;
}

function tablePeriod(text: string) {
	const match = text.match(/([A-Z][a-z]{2} \d{1,2}, \d{4})\s*-\s*([A-Z][a-z]{2} \d{1,2}, \d{4})/);
	if (!match) return undefined;
	return match.slice(1).map(value => new Date(value + " UTC").toISOString().slice(0, 10));
}
async function reportRow(page: Page, range: { start: string; end: string }): Promise<Locator | undefined> {
	const rows = page.getByRole("row");
	for (let i = 0; i < (await rows.count()); i++) {
		const row = rows.nth(i),
			cells = await row.locator("td").allTextContents();
		const dates = tablePeriod(cells[2] ?? "");
		if (dates?.[0] === range.start && dates[1] === range.end && cells[0]?.trim() === "所有交易" && cells[3]?.trim() === "CSV") return row;
	}
}

export async function readPaypalReports(page: Page, verification?: Verification, progress?: SyncStepReporter, range: SyncRange = { mode: "all" }): Promise<BankOutcome> {
	const spans = paypalQueryRanges(range);
	await page.goto("https://www.paypal.com/reports/dlog", { waitUntil: "domcontentloaded", timeout: 25000 });
	await page.getByText("交易活動報告", { exact: true }).first().waitFor({ timeout: 45000 });
	if (!trustedBankUrl("paypal", page.url())) throw new Error("PayPal 報表網址不符");
	await page.getByText(/過去 7 年內最多長達 12 個月/).waitFor({ timeout: 12000 });
	const close = page.getByRole("button", { name: "Close", exact: true });
	if (await close.isVisible()) await close.click();
	progress?.("statement_query", { expected: "交易活動報告、所有交易、CSV、每份最多 12 個月", observed: `${spans[0].start} ～ ${spans.at(-1)!.end} · ${spans.length} 份報表` });
	// Enqueue the whole first import before waiting for PayPal's asynchronous generation.
	for (const span of spans) {
		verification?.signal.throwIfAborted();
		const existing = await reportRow(page, span);
		// A ready report ending today is a snapshot: request a fresh one so later
		// synchronizations also receive transactions added since the last export.
		const refresh = !!existing && span.end === todayAt(new Date()) && (await existing.getByRole("button", { name: "下載", exact: true }).isVisible());
		if (existing && !refresh) continue;
		const previousRows = await page.getByRole("row").count();
		await page.locator("select").first().selectOption({ label: "所有交易" });
		await page.locator("select").nth(1).selectOption({ label: "CSV" });
		await page.locator("input").filter({ visible: true }).first().click();
		await page.locator("#start").fill(span.start.replaceAll("-", "/"));
		await page.locator("#start").press("Tab");
		await page.locator("#end").fill(span.end.replaceAll("-", "/"));
		await page.locator("#end").press("Tab");
		// A forward jump can temporarily put start after the previous end. Reapply
		// start after end so PayPal commits both validated input values.
		await page.locator("#start").fill(span.start.replaceAll("-", "/"));
		await page.locator("#start").press("Tab");
		const chosen = await page.locator("input").filter({ visible: true }).first().inputValue();
		if (chosen !== `${span.start.replaceAll("-", "/")}-${span.end.replaceAll("-", "/")}`) throw new Error("PayPal 未套用要求的報表期間");
		await page.getByText("交易活動報告", { exact: true }).first().click();
		await page.getByRole("button", { name: "建立報告", exact: true }).click();
		const deadline = Date.now() + 20000;
		const confirmed = async () => {
			const row = await reportRow(page, span);
			return !!row && (!refresh || !(await row.getByRole("button", { name: "下載", exact: true }).isVisible()) || (await page.getByRole("row").count()) > previousRows);
		};
		while (!(await confirmed()) && Date.now() < deadline) await setTimeout(500, undefined, { signal: verification?.signal });
		if (!(await confirmed())) {
			await unexpectedBankScreen(page, progress, `${span.start} ～ ${span.end} 的 CSV 報告已提交`);
			return { status: "error", detail: "PayPal 未確認報表申請，已停止以避免重複申請" };
		}
		progress?.("report_submitted", { expected: "所有交易、CSV、要求期間的報表列", observed: `${span.start} ～ ${span.end} · 已提交` });
	}
	const accounts = new Map<string, BankStatement["accounts"][number]>(),
		transactions: BankStatement["transactions"] = [];
	const balanceSpans = new Map<string, string>();
	const remaining = [...spans];
	let waitingCount = -1;
	const deadline = Date.now() + 600000;
	while (remaining.length) {
		verification?.signal.throwIfAborted();
		for (const span of [...remaining]) {
			const row = await reportRow(page, span);
			if (!row) throw new Error("PayPal 報表列消失，無法確認匯入範圍");
			const text = await row.innerText();
			const download = row.getByRole("button", { name: "下載", exact: true });
			if (!(await download.isVisible())) {
				if (!/已提交|處理中|進行中|正在處理|Submitted|In progress/i.test(text)) {
					await unexpectedBankScreen(page, progress, "CSV 報表已提交、處理中或下載");
					return { status: "error", detail: "PayPal 報表狀態與預期不符" };
				}
				continue;
			}
			const received = page.waitForEvent("download", { timeout: 30000 });
			await download.click();
			const file = await received;
			const contents = await readDownloadedCsv(file);
			let statement: BankStatement | undefined;
			try {
				statement = parsePaypalReport(contents);
			} catch (error) {
				const detail = error instanceof Error ? error.message.slice(0, 250) : "PayPal CSV 無法解析";
				progress?.("screen_unexpected", { expected: "PayPal CSV 的日期、幣別、狀態、金額與交易 ID", observed: detail });
				return { status: "error", detail };
			}
			if (statement) {
				if (statement.transactions.some(tx => tx.date < span.start || tx.date > span.end)) throw new Error("PayPal CSV 的交易日期超出要求期間");
				for (const account of statement.accounts) {
					if (!balanceSpans.has(account.key) || span.end >= balanceSpans.get(account.key)!) {
						accounts.set(account.key, account);
						balanceSpans.set(account.key, span.end);
					}
				}
				transactions.push(...statement.transactions);
			}
			progress?.("report_downloaded", { expected: "CSV 欄位、交易日期、原始交易 ID", observed: `${span.start} ～ ${span.end} · ${statement?.transactions.length ?? 0} 筆` });
			remaining.splice(remaining.indexOf(span), 1);
		}
		if (!remaining.length) break;
		if (Date.now() > deadline) return { status: "error", detail: `PayPal 尚有 ${remaining.length} 份報表未就緒；申請已保留，下次同步會接續下載` };
		if (waitingCount !== remaining.length) {
			progress?.("report_waiting", { expected: "PayPal 報表佇列完成", observed: `尚有 ${remaining.length} 份報表處理中；已讀取 ${transactions.length} 筆，等待官網完成` });
			waitingCount = remaining.length;
		}
		await setTimeout(10000, undefined, { signal: verification?.signal });
		await page.getByRole("button", { name: "重新整理", exact: true }).click();
		await setTimeout(1000, undefined, { signal: verification?.signal });
	}
	if (!accounts.size) return { status: "skipped", detail: "PayPal 已完成全部報表查詢，期間內沒有已完成的交易" };
	// Balances are taken from the newest nonempty report for each currency.
	const uniqueTransactions = consolidatePaypalTransactions(transactions);
	const dates = uniqueTransactions.map(row => row.date).sort();
	progress?.("statement_period", { expected: "全部所選報表下載完成、實際交易日期及筆數", observed: dates.length ? `${dates[0]} ～ ${dates.at(-1)} · ${dates.length} 筆` : "所選期間沒有已完成交易" });
	return { statement: bankStatement({ accounts: [...accounts.values()], transactions: uniqueTransactions }) };
}
