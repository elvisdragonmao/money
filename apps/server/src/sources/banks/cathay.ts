import { createHash } from "node:crypto";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import type { Locator, Page } from "playwright-core";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { trustedBankUrl, unexpectedBankScreen } from "../browser/login.ts";
import type { BankOutcome, BankStatement } from "../../sync/statement.ts";
import { parseDepositTable, readDepositTables } from "../browser/depositTables.ts";

const headings = ["交易日期", "帳務日期", "說明", "提出", "存入", "餘額", "交易資訊", "備註"];

async function optionsFor(page: Page, field: Locator) {
	if ((await field.getAttribute("aria-expanded")) !== "true") await field.press("ArrowDown", { timeout: 6000 });
	const listId = await field.getAttribute("aria-controls");
	const scope = listId ? page.locator("[role=listbox]").and(page.locator(`[id=${JSON.stringify(listId)}]`)) : page;
	const options = scope.getByRole("option").filter({ visible: true }).and(page.locator(":not([aria-disabled=true])"));
	await options.first().waitFor({ timeout: 6000 });
	return options;
}

async function selectDate(page: Page, input: Locator, date: string) {
	const [year, month, day] = date.split("-");
	await input.click({ timeout: 6000 });
	const yearButton = page.locator("button:visible").filter({ hasText: /^\d{4}$/ });
	await yearButton.waitFor({ timeout: 4000 });
	if ((await yearButton.innerText()).trim() !== year) {
		await yearButton.click({ timeout: 4000 });
		await page.locator(`[id="year_${year}"]`).click({ timeout: 4000 });
	}
	const monthButton = page.locator("button:visible").filter({ hasText: /^\d{1,2} 月$/ });
	const label = `${Number(month)} 月`;
	if ((await monthButton.innerText()).trim() !== label) {
		await monthButton.click({ timeout: 4000 });
		await page.getByText(label, { exact: true }).filter({ visible: true }).last().click({ timeout: 4000 });
	}
	await page
		.locator("p:visible")
		.filter({ hasText: new RegExp(`^${Number(day)}$`) })
		.click({ timeout: 4000 });
	if ((await input.inputValue()) !== date.replaceAll("-", "/")) throw new Error("Bank rejected date");
	await page.getByText("臺幣帳戶明細", { exact: true }).filter({ visible: true }).first().click();
	await yearButton.waitFor({ state: "hidden", timeout: 4000 });
}

export async function readCathayStatement(page: Page, progress?: SyncStepReporter, range: SyncRange = { mode: "month" }): Promise<BankOutcome> {
	if (!trustedBankUrl("cathay", page.url())) return { status: "error", detail: "網銀導向未驗證的網址" };
	const fail = async (expected: string, detail: string): Promise<BankOutcome> => {
		await unexpectedBankScreen(page, progress, expected);
		return { status: "error", detail };
	};
	const title = page.getByText("臺幣帳戶明細", { exact: true }).filter({ visible: true }).first();
	const account = page.getByRole("combobox", { name: "帳號", exact: true });
	const period = page.getByRole("combobox", { name: "查詢期間", exact: true });
	const query = page.getByRole("button", { name: "查詢", exact: true }).filter({ visible: true });
	const queryFields = "臺幣帳戶明細、帳號、查詢期間與查詢";
	const formReady = await Promise.all([title, account, period, query].map(locator => locator.waitFor({ timeout: 12000 }))).then(
		() => true,
		() => false
	);
	if (!formReady || (await Promise.all([account, period, query].map(locator => locator.count()))).some(count => count !== 1)) return fail(queryFields, "未找到國泰明細查詢表單");
	await title.click();
	progress?.("statement_read", { expected: queryFields, observed: queryFields });

	const accountOptions = await optionsFor(page, account).catch(() => undefined);
	if (!accountOptions) return fail("可查詢的臺幣帳號", "國泰未顯示可查詢的帳號");
	const labels = await accountOptions.allInnerTexts();
	const choices = labels.map(label =>
		label
			.replace(/\s+/g, " ")
			.trim()
			.match(/^(\d{12})(?!\d)\s*(.*)$/)
	);
	if (choices.some(choice => !choice) || new Set(choices.map(choice => choice?.[1])).size !== labels.length) return fail("可分辨的臺幣帳號", "無法分辨國泰的臺幣帳號");

	const ranges = cathayQueryRanges(range);
	const updatesBalance = ranges.at(-1)?.end === cathayQueryRanges({ mode: "month" })[0].end;
	const accounts: BankStatement["accounts"] = [];
	const transactions: BankStatement["transactions"] = [];
	for (const [index, choice] of choices.entries()) {
		const [, number, nickname] = choice!;
		for (const dates of ranges) {
			const periodLabel = `${dates.start} ～ ${dates.end}`;
			const accountExpected = `第 ${index + 1} 個臺幣帳戶 · ${periodLabel}`;
			const options = await optionsFor(page, account).catch(() => undefined);
			const selected = options?.and(page.getByRole("option", { name: new RegExp(`^${number}(?!\\d)`) }));
			if (!selected || (await selected.count()) !== 1) return fail(accountExpected, "無法重新選取國泰臺幣帳戶");
			await selected.click();
			const periods = await optionsFor(page, period).catch(() => undefined);
			const scope = periods?.and(page.getByRole("option", { name: "自行輸入", exact: true }));
			if (!scope || (await scope.count()) !== 1) return fail(periodLabel, "找不到國泰的自訂查詢區間");
			await scope.click();
			const startInput = page.getByPlaceholder("開始日期", { exact: true });
			const endInput = page.getByPlaceholder("結束日期", { exact: true });
			try {
				await selectDate(page, startInput, dates.start);
				await selectDate(page, endInput, dates.end);
			} catch {
				return fail(periodLabel, "國泰未接受指定的查詢日期");
			}
			progress?.("statement_query", { expected: accountExpected, observed: accountExpected });

			const [response] = await Promise.all([
				page
					.waitForResponse(res => trustedBankUrl("cathay", res.url()) && new URL(res.url()).pathname.endsWith("/B_ACCT_Q_TransferDetail") && res.request().method() === "POST", { timeout: 12000 })
					.catch(() => undefined),
				query.click({ timeout: 6500 })
			]);
			if (!response?.ok() || (await response.finished())) return fail("國泰臺幣明細查詢成功", "國泰明細查詢未成功回應");
			const result = page.locator(".print:visible").filter({ has: page.locator("p").filter({ hasText: new RegExp(`^${number}(?:\\s|$)`) }) });
			if (
				!(await result.waitFor({ timeout: 10000 }).then(
					() => true,
					() => false
				))
			)
				return fail(accountExpected, "明細結果未顯示所查詢的國泰帳戶");
			const printed = await result.innerText({ timeout: 6000 });
			const requestedDates = `自 ${dates.start.replaceAll("-", "/")} 至 ${dates.end.replaceAll("-", "/")}`;
			if (!printed.includes(requestedDates)) return fail(periodLabel, "銀行結果的日期範圍與查詢不符");
			const count = printed.match(/筆數[：:]\s*([\d,]+)\s*筆/);
			if (!count || !/幣別[：:]\s*TWD/.test(printed)) return fail("臺幣幣別及交易筆數", "國泰明細未提供可核對的幣別或筆數");
			const total = Number(count[1].replaceAll(",", ""));
			const key = createHash("sha256").update(`cathay-twd:${number}`).digest("hex");
			const name = nickname?.trim().slice(0, 80) || `臺幣帳戶 · ${number.slice(-4)}`;
			if (total === 0) {
				if (!accounts.some(account => account.key === key)) accounts.push({ key, number, name, type: "銀行帳戶", currency: "TWD" });
				progress?.("statement_verified", { expected: accountExpected, observed: "官方顯示 0 筆" });
				continue;
			}
			const tables = await readDepositTables(result.locator("table:visible"));
			const table = tables.find(table => headings.every(label => table.headings.includes(label)));
			if (!table) return fail(headings.join("、"), "國泰明細欄位與預期不符");
			progress?.("statement_columns", { expected: headings.join("、"), observed: table.headings.join("、") });
			let rows: ReturnType<typeof parseDepositTable> = undefined;
			try {
				rows = parseDepositTable(table);
			} catch {
				return fail("可辨識的交易日期、提出與存入金額", "國泰明細包含無法辨識的日期或金額");
			}
			if (rows?.length !== total) return fail(`${total} 筆國泰交易明細`, "國泰明細筆數與銀行標示不符");

			const newest = rows.toSorted((left, right) => right.date.localeCompare(left.date) || (right.time ?? "").localeCompare(left.time ?? ""))[0];
			const balance = {
				key,
				number,
				name,
				type: "銀行帳戶" as const,
				currency: "TWD" as const,
				balanceMinor: updatesBalance && Number.isSafeInteger(newest.balanceMinor) ? newest.balanceMinor : undefined
			};
			const existing = accounts.findIndex(account => account.key === key);
			if (existing < 0) accounts.push(balance);
			else accounts[existing] = balance;
			transactions.push(...rows.map(({ balanceMinor: _, ...row }) => ({ ...row, account: key, posted: row.posted ?? row.date })));
			progress?.("statement_verified", { expected: accountExpected, observed: `已讀取 ${total} 筆，與官方標示相符` });
		}
	}
	return { statement: { accounts, transactions } };
}
