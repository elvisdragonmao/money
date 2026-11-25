import { access, chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { bankStatement, bankUrls, type BankId, type BankOutcome, type BankReader } from "./bankSync.ts";

type Table = { headings: string[]; rows: string[][] };
const tableMenu: Record<BankId, RegExp> = {
	cathay: /^(臺幣明細|台幣明細)$/,
	chinatrust: /^(臺幣活存明細|台幣活存明細)$/,
	line: /^帳戶交易明細查詢$/,
	taishin: /^(臺幣活存明細|台幣活存明細|查看明細)$/,
	post: /^交易明細查詢$/
};

export async function openBank(browserDir: string, bank: BankId, executablePath: string, headless: boolean) {
	const directory = join(browserDir, bank);
	await mkdir(directory, { mode: 0o700, recursive: true });
	await chmod(directory, 0o700);
	return chromium.launchPersistentContext(directory, { executablePath, headless, locale: "zh-TW", acceptDownloads: false, timeout: 20_000 });
}

function dateOf(value: string) {
	const match = value.trim().match(/^(\d{2,4})[.\/年-](\d{1,2})[.\/月-](\d{1,2})(?:\D|$)/);
	if (!match) return;
	const year = Number(match[1]) + (match[1].length < 4 ? 1911 : 0);
	return `${year}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}
function moneyOf(value: string) {
	const text = value
		.trim()
		.replace(/[,\s]/g, "")
		.replace(/^(NT\$|TWD)/, "")
		.replace(/−/g, "-");
	if (/^(|—|–|-)$/.test(text)) return 0;
	if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(text)) return NaN;
	return Math.round(Number(text) * 100);
}

export function parseDepositTable({ headings, rows }: Table) {
	const labels = headings.map(heading => heading.replace(/\s+/g, ""));
	const date = labels.findIndex(label => /^(交易日期|交易日|日期|帳務日期|交易時間|時間|日期時間|交易日期時間)$/.test(label));
	const memo = labels.findIndex(label => /^(摘要|備註|交易摘要|交易項目|交易說明|交易備註|交易內容)$/.test(label));
	const deposited = labels.findIndex(label => /^(存入(金額)?|轉入(金額)?|存款(額|金額)?|收入|收入金額|貸方金額)$/.test(label));
	const spent = labels.findIndex(label => /^(提領(金額)?|提出(金額)?|轉出(金額)?|提款(金額)?|支出(金額)?|扣款(金額)?|借方金額)$/.test(label));
	const signed = labels.findIndex(label => /^(金額|交易金額)$/.test(label));
	const balance = labels.findIndex(label => /^(餘額|存款餘額|帳戶餘額|結存餘額|結餘|可用餘額)$/.test(label));
	if (date < 0 || memo < 0 || (signed < 0 && (deposited < 0 || spent < 0))) return;
	const transactions = rows.flatMap(row => {
		if (!row[date] || !dateOf(row[date])) return [];
		const amount = row[signed] ?? "";
		const direction = amount.match(/^(存入|收入|轉入|匯入|存款|提款|支出|轉出|匯出|扣款|提領|提出)\s*/);
		const amountMinor =
			deposited >= 0 && spent >= 0
				? Math.abs(moneyOf(row[deposited] ?? "")) - Math.abs(moneyOf(row[spent] ?? ""))
				: direction
					? (/^(存入|收入|轉入|匯入|存款)$/.test(direction[1]) ? 1 : -1) * Math.abs(moneyOf(amount.slice(direction[0].length)))
					: /^[+−-]/.test(amount.trim())
						? moneyOf(amount)
						: NaN;
		if (!Number.isSafeInteger(amountMinor) || !amountMinor) throw new Error("Unrecognized account entry");
		return [
			{
				date: dateOf(row[date])!,
				memo: row[memo]?.trim() || "銀行交易",
				amountMinor,
				balanceMinor: balance >= 0 ? moneyOf(row[balance] ?? "") : undefined
			}
		];
	});
	return transactions;
}

async function findTable(page: Page) {
	for (const frame of page.frames()) {
		const tables = await frame.locator("table:visible").evaluateAll(elements =>
			elements.map(element => {
				const lines = Array.from((element as HTMLTableElement).rows);
				const header = lines.findIndex(row => !!row.querySelector("th"));
				const cells = (row: HTMLTableRowElement) =>
					Array.from(row.cells)
						.filter(cell => getComputedStyle(cell).display !== "none")
						.map(cell => cell.innerText.trim());
				return {
					headings: lines[header] ? cells(lines[header]) : [],
					rows: lines.slice(header + 1).map(cells)
				};
			})
		);
		for (const table of tables) {
			const rows = parseDepositTable(table);
			if (rows) return rows;
		}
	}
}

export function browserBankReader(directory: string, executablePath: string, configured: ReadonlySet<string>): BankReader {
	return async bank => {
		if (!configured.has(bank)) return { status: "skipped", detail: "尚未設定此銀行的連線" };
		let context;
		let browser;
		try {
			const storageState = join(directory, bank, "storage-state.json");
			const hasState = await access(storageState).then(
				() => true,
				() => false
			);
			if (hasState) {
				browser = await chromium.launch({ executablePath, headless: true, timeout: 20_000 });
				context = await browser.newContext({ storageState, locale: "zh-TW", acceptDownloads: false });
			} else {
				context = await openBank(directory, bank, executablePath, true);
			}
			const page = context.pages()[0] ?? (await context.newPage());
			await page.goto(bank === "line" ? new URL("/transaction", bankUrls[bank]).href : bankUrls[bank], { waitUntil: "domcontentloaded", timeout: 17_000 });
			await page.locator("body").waitFor({ timeout: 7000 });
			const current = new URL(page.url());
			const institution = new URL(bankUrls[bank]).hostname
				.replace(/^www\./, "")
				.replace(/^ipost\./, "")
				.replace(/^accessibility\./, "");
			if (current.protocol !== "https:" || (current.hostname !== institution && !current.hostname.endsWith(`.${institution}`))) {
				return { status: "error", detail: "網銀導向未驗證的網址" };
			}
			// Navigate only through the bank's read-only transaction history controls.
			const menu = page.getByText(tableMenu[bank], { exact: true }).filter({ visible: true }).first();
			const login = page.locator("input[type=password]:visible").first();
			const account = bank === "line" ? page.locator("#account-dropdown") : page.getByRole("combobox", { name: /帳戶|帳號/ }).first();
			await (bank === "line" ? account.or(login) : menu.or(login))
				.first()
				.waitFor({ timeout: 10_000 })
				.catch(() => {});
			if (bank !== "line" && (await menu.isVisible().catch(() => false))) await menu.click({ timeout: 4000 });
			if (await login.isVisible()) return { status: "error", detail: "銀行登入或裝置驗證未完成" };
			if (await account.isVisible().catch(() => false)) {
				const options = account.locator("option[value]:not([value='']):not([disabled])");
				if ((await options.count()) > 1) return { status: "error", detail: "有多個帳戶，需分別對應明細" };
				if ((await options.count()) === 1) await account.selectOption({ index: (await account.locator("option").count()) - 1 });
			}
			const search = page
				.locator("button")
				.filter({ hasText: /^(查詢|搜尋)$/ })
				.filter({ visible: true })
				.first();
			if (await search.isVisible().catch(() => false)) await search.click({ timeout: 7500 });
			let rows = await findTable(page);
			if (!rows?.length) {
				const grid = page
					.locator("table:visible")
					.filter({ hasText: /摘要|交易內容|交易說明/ })
					.first();
				await grid.waitFor({ timeout: 8500 }).catch(() => {});
				rows = await findTable(page);
			}
			if (!rows?.length) return { status: "error", detail: "網銀未提供可驗證的明細資料" };
			const latest = rows.toSorted((a, b) => b.date.localeCompare(a.date))[0];
			const statement = bankStatement({
				accounts: [{ key: "default-twd", name: bank === "line" ? "LINE Bank 臺幣帳戶" : "臺幣帳戶", currency: "TWD", balanceMinor: latest.balanceMinor }],
				transactions: rows.map(({ balanceMinor: _, ...row }) => ({ ...row, account: "default-twd", posted: row.date }))
			});
			return { statement } satisfies BankOutcome;
		} catch {
			return { status: "error", detail: "網銀明細讀取失敗" };
		} finally {
			await context?.close().catch(() => {});
			await browser?.close().catch(() => {});
		}
	};
}
