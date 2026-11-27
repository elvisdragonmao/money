import { setTimeout } from "node:timers/promises";
import type { Response } from "playwright-core";
import { createHash } from "node:crypto";
import type { Page } from "playwright-core";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { trustedBankUrl, unexpectedBankScreen } from "../browser/login.ts";
import { bankStatement, type BankOutcome, type BankStatement } from "../../sync/statement.ts";
import { parseDepositTable, readDepositTables } from "../browser/depositTables.ts";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const labels = ["日期", "摘要", "支出", "存入", "結餘", "備註", "對方帳號", "註記"];

type Detail = { trnDtRaw?: unknown; actDtTm?: unknown; dbAmt?: unknown; crAmt?: unknown; balanceAmt?: unknown; memo1?: unknown };
const minor = (value: unknown) => Math.round(Number(String(value ?? "").replaceAll(",", "")) * 100);

/**
 * The posting date and time CTBC's statement API reports beside the table's single date column, keyed by
 * `date|amountMinor|balanceMinor` so each table row finds its own entry. The table's date is the transaction date
 * (`trnDt`); `actDtTm` is when the bank booked it. That is the real time of a transfer, ATM or cash deposit made the
 * same day, but debit card purchases (簽帳卡) are booked in a nightly batch, so they keep no time. Keys that occur
 * twice are dropped rather than guessed.
 */
export function chinatrustTiming(details: Detail[]) {
	const timing = new Map<string, { posted?: string; time?: string }>();
	const seen = new Set<string>();
	for (const detail of details) {
		const trn = String(detail.trnDtRaw ?? "").match(/^(\d{4})(\d{2})(\d{2})$/);
		const act = String(detail.actDtTm ?? "").match(/^(\d{4}-\d{2}-\d{2}) ((?:[01]\d|2[0-3]):[0-5]\d)/);
		const amount = minor(detail.crAmt) - minor(detail.dbAmt);
		const balance = minor(detail.balanceAmt);
		if (!trn || !act || !Number.isSafeInteger(amount) || !amount || !Number.isSafeInteger(balance)) continue;
		const date = `${trn[1]}-${trn[2]}-${trn[3]}`;
		const key = `${date}|${amount}|${balance}`;
		if (seen.has(key)) {
			timing.delete(key);
			continue;
		}
		seen.add(key);
		const sameDay = act[1] === date;
		timing.set(key, { ...(sameDay ? {} : { posted: act[1] }), ...(sameDay && String(detail.memo1 ?? "").trim() !== "簽帳卡" ? { time: act[2] } : {}) });
	}
	return timing;
}

export async function readChinatrustStatement(page: Page, progress?: SyncStepReporter, selection: SyncRange = { mode: "month" }): Promise<BankOutcome> {
	const fail = async (expected: string, detail: string): Promise<BankOutcome> => {
		await unexpectedBankScreen(page, progress, expected);
		return { status: "error", detail };
	};
	if (!trustedBankUrl("chinatrust", page.url())) return { status: "error", detail: "網銀導向未驗證的網址" };
	const title = page.getByRole("heading", { name: "活存明細查詢", exact: true });
	if (!(await title.isVisible())) {
		await page.getByRole("link", { name: "臺幣/轉帳", exact: true }).hover({ timeout: 6000 });
		await page.getByText("活存明細查詢", { exact: true }).filter({ visible: true }).first().click({ timeout: 6000 });
	}
	await title.waitFor({ timeout: 10000 });
	const replies = new Map<string, { code?: string; rsData?: { detailList?: unknown[]; nextKey?: unknown } }>();
	const capture = async (response: Response) => {
		if (!trustedBankUrl("chinatrust", response.url()) || !new URL(response.url()).pathname.endsWith("/ebmwResource") || response.request().method() !== "POST") return;
		try {
			const request = response.request().postDataJSON();
			if (request?.resource !== "/twrbc-deposit/qu002/011") return;
			const body = await response.json();
			replies.set(JSON.stringify([request.rqData.accountId, request.rqData.type]), body);
		} catch {}
	};
	page.on("response", capture);
	try {
		await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 });
		await title.waitFor({ timeout: 10000 });
		const accountBox = page.locator('.dropdown[data-title="帳號"]');
		await accountBox.waitFor({ timeout: 10000 });
		const monthTabs = page.locator(".nav-link").filter({ hasText: /^\s*\d{4}\/\d{2}\s*$/ });
		await monthTabs.first().waitFor({ timeout: 8000 });
		const months = (await monthTabs.allTextContents()).map(text => text.trim()).sort();
		if (!months.length || months.length > 6 || new Set(months).size !== months.length) return fail("六個月份的活存明細頁籤", "無法辨識中國信託的可查詢月份");
		const selected = selection.mode === "all" ? undefined : cathayQueryRanges(selection);
		const start = selected?.[0].start ?? months[0].replace("/", "-") + "-01";
		const end = selected?.at(-1)?.end ?? cathayQueryRanges({ mode: "month" })[0].end;
		if (start < months[0].replace("/", "-") + "-01") return fail("近六個月的活存明細", "指定期間超出活存明細可查範圍，較早紀錄需使用歷史明細下載");
		const requested = months.filter(month => month.replace("/", "-") >= start.slice(0, 7) && month.replace("/", "-") <= end.slice(0, 7));
		if (!requested.length) return fail("可查詢的活存月份", "指定期間沒有可查詢的月份");
		await accountBox.locator(".dropdown-toggle").click();
		const options = accountBox.locator(".dropdown-item");
		await options.first().waitFor({ timeout: 6000 });
		const choices = await options.evaluateAll(elements =>
			elements.map(el => {
				const fields = el.querySelectorAll(".div-tb .td");
				return { number: fields[0]?.textContent?.trim() ?? "", name: fields[2]?.textContent?.trim() ?? "", balance: el.querySelector(".txt_money")?.textContent?.trim() ?? "" };
			})
		);
		await title.click();
		if (!choices.length || choices.some(item => !/^\d{12,20}$/.test(item.number)) || new Set(choices.map(item => item.number)).size !== choices.length)
			return fail("可辨識的臺幣活存帳戶", "中國信託未提供可辨識的帳戶清單");
		progress?.("statement_read", { expected: "活存明細查詢與全部臺幣活存帳戶", observed: `共 ${choices.length} 個帳戶，${start} ～ ${end}` });
		const accounts: BankStatement["accounts"] = [];
		const transactions: BankStatement["transactions"] = [];
		for (const [index, account] of choices.entries()) {
			const key = hash("chinatrust-twd:" + account.number);
			const amount = account.balance.replaceAll(",", "");
			if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return fail("帳戶餘額", "中國信託的帳戶餘額無法辨識");
			accounts.push({
				key,
				number: account.number,
				name: `${account.name || "臺幣帳戶"} · ${account.number.slice(-4)}`,
				type: "銀行帳戶",
				currency: "TWD",
				balanceMinor: Math.round(Number(amount) * 100)
			});
			await accountBox.locator(".dropdown-toggle").click();
			await options.filter({ hasText: account.number }).click({ timeout: 5000 });
			if ((await accountBox.locator("input").inputValue()).replace(/\D/g, "") !== account.number) return fail("已選取的臺幣活存帳號", "中國信託未切換到所選帳戶");
			for (const month of requested) {
				const expected = `第 ${index + 1} 個臺幣帳戶 · ${month}`;
				progress?.("statement_query", { expected, observed: expected });
				const newest = months.at(-1)!;
				const offset = (Number(newest.slice(0, 4)) - Number(month.slice(0, 4))) * 12 + Number(newest.slice(-2)) - Number(month.slice(-2));
				const type = offset ? `m-${offset}` : "m0";
				const responseKey = JSON.stringify([account.number, type]);
				await monthTabs.filter({ hasText: month }).click({ timeout: 6000 });
				for (let attempt = 0; attempt < 80 && !replies.has(responseKey); attempt++) await setTimeout(100);
				const body = replies.get(responseKey);
				if (body?.code !== "0000" || !Array.isArray(body?.rsData?.detailList)) return fail(expected, "中國信託未提供有效的活存明細回應");
				if (body.rsData.nextKey || body.rsData.detailList.length >= 3000) return fail("完整的活存明細", "中國信託查詢仍有後續資料，請縮短匯入期間");
				const count = body.rsData.detailList.length;
				const table = page.locator("table:visible").filter({ has: page.getByRole("columnheader", { name: "摘要", exact: true }) });
				if (count === 0) {
					progress?.("statement_verified", { expected, observed: "銀行回報 0 筆" });
					continue;
				}
				await page.waitForFunction(
					({ month, count }) => {
						const active = document.querySelector(".nav-link.active")?.textContent?.trim();
						const tables = [...document.querySelectorAll("table")].filter(table => table.getClientRects().length && getComputedStyle(table).visibility !== "hidden");
						const table = tables.find(table => [...table.querySelectorAll("th")].some(th => th.textContent?.trim() === "摘要"));
						return active === month && table?.querySelectorAll("tbody tr").length === count;
					},
					{ month, count },
					{ timeout: 7000 }
				);
				const grids = await readDepositTables(table);
				const grid = grids.find(grid => labels.every(label => grid.headings.includes(label)));
				if (!grid) return fail(labels.join("、"), "中國信託的活存明細欄位與預期不符");
				progress?.("statement_columns", { expected: labels.join("、"), observed: grid.headings.join("、") });
				const parsed = parseDepositTable(grid);
				if (!parsed || parsed.length !== count || parsed.some(row => row.date.slice(0, 7) !== month.replace("/", "-"))) return fail(expected, "中國信託明細的月份或筆數與銀行回應不符");
				const timing = chinatrustTiming(body.rsData.detailList as Detail[]);
				let timed = 0;
				for (const { balanceMinor, ...row } of parsed) {
					if (row.date < start || row.date > end) continue;
					const identityMemo = [...new Set([row.memo, row.bankFields?.["備註"], row.bankFields?.["註記"]].filter(value => value && value !== "-"))].join(" · ");
					// The id keeps using the table's date, so rows imported before timing was read are updated, not duplicated.
					const when = timing.get(`${row.date}|${row.amountMinor}|${balanceMinor}`);
					if (when?.time) timed++;
					transactions.push({ ...row, ...when, memo: identityMemo, account: key, id: hash(JSON.stringify([row.date, row.amountMinor, identityMemo, balanceMinor])) });
				}
				progress?.("statement_verified", { expected, observed: `已讀取 ${count} 筆，與銀行回報相符；${timed} 筆有交易時間` });
			}
		}
		return { statement: bankStatement({ accounts, transactions }) };
	} finally {
		page.off("response", capture);
	}
}
