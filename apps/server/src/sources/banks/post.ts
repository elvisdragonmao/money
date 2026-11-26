import { createHash } from "node:crypto";
import type { Page } from "playwright-core";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { trustedBankUrl, unexpectedBankScreen } from "../browser/login.ts";
import { bankStatement, type BankOutcome, type BankStatement } from "../../sync/statement.ts";
import { parseDepositTable } from "../browser/depositTables.ts";

const money = (value: string) => {
	const text = value.replace(/[,\s]/g, "");
	if (!text) return 0;
	if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) throw new Error("郵局金額格式與預期不符");
	return Math.round(Number(text) * 100);
};
const roc = (iso: string) => `${Number(iso.slice(0, 4)) - 1911}/${iso.slice(5, 7)}/${iso.slice(8, 10)}`;

async function settle(page: Page) {
	await page.waitForFunction(
		() => {
			const bank = window as unknown as { angular?: { element: (el: HTMLElement) => { injector: () => { get: (name: string) => { pendingRequests: unknown[] } } } } };
			return bank.angular?.element(document.body).injector().get("$http").pendingRequests.length === 0;
		},
		undefined,
		{ timeout: 15000 }
	);
	await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function datePicker(page: Page, model: string, date: string) {
	const input = page.locator(`input[ng-model="inputVO.${model}"]`);
	await input.click({ timeout: 5000 });
	const calendar = page.locator("#ui-datepicker-div:visible");
	await calendar.locator(".ui-datepicker-year").selectOption(date.slice(0, 4));
	await calendar.locator(".ui-datepicker-month").selectOption(String(Number(date.slice(5, 7)) - 1));
	await calendar.locator(`td[data-year="${date.slice(0, 4)}"][data-month="${Number(date.slice(5, 7)) - 1}"] a[data-date="${Number(date.slice(8, 10))}"]`).click();
	if ((await input.inputValue()) !== roc(date)) throw new Error("郵局查詢日期與選擇不符");
}

export async function readPostStatement(page: Page, progress?: SyncStepReporter, range: SyncRange = { mode: "all" }): Promise<BankOutcome> {
	const fail = async (expected: string, detail: string): Promise<BankOutcome> => {
		await unexpectedBankScreen(page, progress, expected);
		return { status: "error", detail };
	};
	if (!trustedBankUrl("post", page.url())) return fail("網路郵局官方帳務頁面", "網路郵局網址與預期不符");
	await page.getByText("資產總覽", { exact: true }).and(page.locator("a")).click();
	await page.locator('a[ng-click="doPbActDtl(pbAct.DATA)"]:visible').waitFor({ timeout: 15000 });
	await settle(page);
	const expand = page.locator("#itemPbAct:visible");
	if (await expand.count()) {
		await expand.click();
		await page.waitForFunction(
			() => {
				const rows = [...document.querySelectorAll<HTMLElement>('[ng-repeat="pbAct in pbActnoList | limitTo: pbActLimit"]')].filter(
					el => el.getClientRects().length && getComputedStyle(el).display !== "none"
				);
				const count = Number(rows[0]?.querySelectorAll(".css_td")[1]?.textContent?.trim());
				return Number.isInteger(count) && count > 0 && rows.length === count + 1;
			},
			undefined,
			{ timeout: 10000 }
		);
	}
	const accountsOnPage = await page
		.locator('[ng-repeat="pbAct in pbActnoList | limitTo: pbActLimit"]:visible')
		.evaluateAll(els => els.map(el => [...el.querySelectorAll<HTMLElement>(":scope > .css_td")].map(cell => cell.innerText.trim())));
	const accounts = accountsOnPage.flatMap(cells => (/^\d{6}-\d\s+\d{6}-\d$/.test(cells[1] ?? "") ? [{ number: cells[1].replace(/\D/g, ""), balanceMinor: money(cells[2]) }] : []));
	if (!accounts.length || accountsOnPage.length !== accounts.length + 1) return fail("全部存簿帳號與餘額", "網路郵局的存簿帳戶清單無法完整對應");
	progress?.("statement_read", { expected: "資產總覽、存簿帳號與餘額", observed: `已核對 ${accounts.length} 個存簿帳戶` });
	const transactions: BankStatement["transactions"] = [];
	const outputAccounts: BankStatement["accounts"] = [];
	for (const account of accounts) {
		await openQuery(page);
		const startInput = page.locator('input[ng-model="inputVO.cntx_est_date"]');
		const minimum = (await startInput.getAttribute("e-datepick-mindate"))?.replaceAll("/", "-");
		const maximum = (await startInput.getAttribute("e-datepick-maxdate"))?.replaceAll("/", "-");
		if (!minimum || !maximum || !/^\d{4}-\d{2}-\d{2}$/.test(minimum) || !/^\d{4}-\d{2}-\d{2}$/.test(maximum)) return fail("銀行可查詢的日期上下限", "網路郵局沒有提供有效的日期範圍");
		const selected = range.mode === "all" ? [{ start: minimum, end: maximum }] : cathayQueryRanges(range);
		const start = selected[0].start,
			end = selected.at(-1)!.end;
		if (start < minimum || end > maximum) return fail(`${minimum} ～ ${maximum}`, "所選日期超出網路郵局近一年查詢範圍");
		const periods: { start: string; end: string }[] = [];
		let cursor = start;
		while (cursor <= end) {
			const next = new Date(cursor + "T00:00:00Z");
			next.setUTCMonth(next.getUTCMonth() + 5, 1);
			next.setUTCMonth(next.getUTCMonth() + 1, 0);
			const stop = [next.toISOString().slice(0, 10), end].sort()[0];
			periods.push({ start: cursor, end: stop });
			next.setTime(Date.parse(stop + "T00:00:00Z") + 86400000);
			cursor = next.toISOString().slice(0, 10);
		}
		const key = createHash("sha256")
			.update("post-twd:" + account.number)
			.digest("hex");
		outputAccounts.push({ key, number: account.number, name: `中華郵政存簿 · ${account.number.slice(-4)}`, type: "銀行帳戶", currency: "TWD", balanceMinor: account.balanceMinor });
		for (const period of periods) {
			await openQuery(page);
			await page.locator('input[name="PB_ACTNO"]').click();
			const options = page.locator("ul.ui-autocomplete:visible .ui-menu-item-wrapper");
			const labels = await options.allTextContents();
			const index = labels.findIndex(label => label.replace(/\D/g, "") === account.number);
			if (index < 0 || labels.length !== accounts.length) return fail("存簿查詢清單與資產總覽一致", "網路郵局查詢帳號清單不符");
			await options.nth(index).click();
			await page.locator('label[for="RD_TXN_1"]').click();
			await page.locator('label[for="dateType_6"]').click();
			await datePicker(page, "cntx_est_date", period.start);
			await datePicker(page, "cntx_end_date", period.end);
			progress?.("statement_query", { expected: "存簿帳號、區間查詢、自訂日期", observed: `帳戶末四碼 ${account.number.slice(-4)} · ${period.start} ～ ${period.end}` });
			await page.locator('a[ng-click="doSubmit();"]').click();
			await page.locator("#KEY_INPUT").waitFor({ timeout: 15000 });
			await settle(page);
			const empty = page.getByText("查無資料！", { exact: true }).filter({ visible: true });
			if (await empty.count()) {
				const text = await page.locator("body").innerText();
				if (!text.includes(account.number) || !text.includes(roc(period.start)) || !text.includes(roc(period.end))) return fail("查無資料的帳號及起訖日期", "郵局空白結果與查詢條件不符");
				progress?.("statement_verified", { expected: "查無資料！", observed: `帳戶末四碼 ${account.number.slice(-4)} · 所選期間沒有交易` });
				continue;
			}
			await page.locator('select[ng-model="selLimit"]').selectOption({ label: "全部" });
			await settle(page);
			const body = await page.locator("body").innerText();
			if (!body.includes(account.number) || !body.includes(`${roc(period.start)}~${roc(period.end)}`)) return fail("查詢結果的帳號與起訖日期", "網路郵局查詢結果與所選條件不符");
			const total = body.match(/共\s*(\d+)\s*筆/);
			const header = page.getByText("提款金額", { exact: true });
			const grid = await header.evaluate(el => {
				const table = el.closest("#css_table2");
				if (!table) return;
				return [...table.querySelectorAll<HTMLElement>(":scope > .css_tr")].map(row => [...row.querySelectorAll<HTMLElement>(":scope > .css_td")].map(cell => cell.innerText.trim()));
			});
			if (!total || !grid || grid.length !== Number(total[1]) + 1 || grid[0].map(x => x.replace(/\s/g, "")).join(",") !== "交易日期交易時間,摘要,沖銷記號,提款金額,存款金額,結存金額,備註,附言")
				return fail("交易日期、摘要、提款、存款、結存、備註、附言及完整筆數", "網路郵局明細欄位或筆數與預期不符");
			const rows = grid.slice(1);
			const entries = rows.filter(row => money(row[3]) !== 0 || money(row[4]) !== 0);
			for (const row of entries) {
				if (row[2]) return fail("無沖銷記號的交易", "郵局明細包含沖銷資料，需要確認後再匯入");
				const parsed = parseDepositTable({ headings: ["交易日期", "摘要", "提款金額", "存款金額"], rows: [[row[0], row[1], row[3], row[4]]] })?.[0];
				if (!parsed || parsed.date < period.start || parsed.date > period.end) return fail("查詢區間內的交易日期與金額", "網路郵局交易日期或金額無法辨識");
				const related = rows.filter(other => other !== row && money(other[3]) === 0 && money(other[4]) === 0 && other[0] === row[0] && other[5] === row[5]);
				const fields = Object.fromEntries(
					[
						["摘要", row[1]],
						["備註", row[6]],
						["附言", [row[7], ...related.map(other => other[7])].filter(Boolean).join(" · ")],
						["結存金額", row[5]],
						...related.map((other, i) => [`補充明細 ${i + 1}`, [other[1], other[6], other[7]].filter(Boolean).join(" · ")])
					].filter(([, value]) => value)
				);
				const id = createHash("sha256")
					.update(JSON.stringify([account.number, row[0], row[1], row[3], row[4], row[5]]))
					.digest("hex");
				transactions.push({ ...parsed, id, posted: parsed.date, account: key, bankFields: fields });
			}
			const openings = rows.filter(row => row[1] === "新立數存" && money(row[3]) === 0 && money(row[4]) === 0 && money(row[5]) === 0);
			const unmatched = rows.filter(row => !entries.includes(row) && !openings.includes(row) && entries.filter(other => other[0] === row[0] && other[5] === row[5]).length !== 1);
			if (unmatched.length) return fail("零元補充資料對應到原交易", "郵局有尚未對應的零元明細，未寫入本次資料");
			progress?.("statement_verified", {
				expected: `${total[1]} 筆銀行資料列`,
				observed: `已核對 ${entries.length} 筆交易、${rows.length - entries.length - openings.length} 筆補充資料及 ${openings.length} 筆零元開戶資料`
			});
		}
	}
	return { statement: bankStatement({ accounts: outputAccounts, transactions }) };
}

async function openQuery(page: Page) {
	const menu = page.getByText("交易明細查詢", { exact: true }).and(page.locator("a")).filter({ visible: true });
	if (!(await menu.count())) await page.getByText("帳戶查詢", { exact: true }).and(page.locator("a")).filter({ visible: true }).click();
	await menu.click();
	await page.locator('input[name="PB_ACTNO"]').waitFor({ timeout: 15000 });
	await settle(page);
}
