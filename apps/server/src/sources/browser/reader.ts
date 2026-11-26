import { browserEnv } from "./display.ts";
import { access, chmod, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { installSavedPasskey } from "./passkey.ts";
import { readEtherfiMcp } from "../etherfi/mcp.ts";
import { readDigitalReport, readPolymarket } from "../reports/digitalReports.ts";
import { continueBankVerification, preparePostLogin, loginAtBank, trustedBankUrl, unexpectedBankScreen } from "./login.ts";
import { bankStatement, type BankOutcome, type BankReader } from "../../sync/statement.ts";
import { bankUrls, type BankId } from "../registry.ts";
import { openChromeProfile } from "./chrome.ts";
import { readPostStatement } from "../banks/post.ts";
import { readTaishinStatement } from "../banks/taishin.ts";
import { readLineStatement } from "../banks/line.ts";
import { readChinatrustStatement } from "../banks/chinatrust.ts";
import { readCathayStatement } from "../banks/cathay.ts";
import { readCathayCards } from "../banks/cathayCards.ts";
import { prepareCathayNotices } from "../banks/cathayNotices.ts";
import { parseDepositTable, readDepositTables } from "./depositTables.ts";

const tableMenu: Partial<Record<BankId, RegExp>> = {
	cathay: /^(臺幣明細|台幣明細)$/,
	chinatrust: /^(臺幣活存明細|台幣活存明細)$/,
	line: /^帳戶交易明細查詢$/,
	taishin: /^(臺幣活存明細|台幣活存明細|查看明細)$/,
	post: /^交易明細查詢$/
};

export async function openBank(browserDir: string, bank: BankId, executablePath: string, headless: boolean, acceptDownloads = false) {
	const directory = join(browserDir, bank);
	await mkdir(directory, { mode: 0o700, recursive: true });
	await chmod(directory, 0o700);
	if (bank === "chinatrust" || bank === "wise" || bank === "etherfi" || bank === "paypal") return openChromeProfile(directory, executablePath, headless);
	return chromium.launchPersistentContext(directory, { executablePath, headless, locale: "zh-TW", acceptDownloads, timeout: 20_000, env: browserEnv() });
}

async function findTable(page: Page) {
	for (const frame of page.frames()) {
		const tables = await readDepositTables(frame.locator("table:visible"));
		for (const table of tables) {
			const rows = parseDepositTable(table);
			if (rows) return rows;
		}
	}
}

async function persistBrowserState(context: BrowserContext, path: string) {
	const temporary = `${path}.${crypto.randomUUID()}`;
	try {
		await context.storageState({ path: temporary });
		await chmod(temporary, 0o600);
		await rename(temporary, path);
	} catch {
		await rm(temporary, { force: true }).catch(() => {});
	}
}

export function browserBankReader(directory: string, executablePath: string, configured: ReadonlySet<string>, external?: BankReader, wallet?: string): BankReader {
	return async (bank, verification, progress, range) => {
		if (bank === "etherfi" && configured.has(bank)) return readEtherfiMcp(directory, verification, progress, range);
		if (!configured.has(bank)) return { status: "skipped", detail: "尚未設定此銀行的連線" };
		const report = bank === "paypal" || bank === "wise" || bank === "etherfi";
		const menuText = tableMenu[bank];
		if (bank === "polymarket") {
			const address = verification?.credentials?.()?.address ?? wallet;
			if (address) progress?.("api_read");
			return readPolymarket(address, verification?.signal, progress, range);
		}
		if (bank === "jkpay") return external ? external(bank, verification, progress) : { status: "error", detail: "街口個人交易需 App 的已授權讀取程式" };
		if (!menuText && !report) return { status: "skipped", detail: "此來源需設定專用讀取方式" };
		let unexpected = false;
		const reportStep = progress;
		progress = (step, evidence) => {
			if (step === "screen_unexpected") unexpected = true;
			reportStep?.(step, evidence);
		};
		let context: BrowserContext | undefined;
		let browser;
		let removePasskey: (() => Promise<void>) | undefined;
		const cancel = () => void context?.close().catch(() => {});
		try {
			progress?.("browser_open");
			const storageState = join(directory, bank, "storage-state.json");
			const hasState =
				!["cathay", "chinatrust", "line", "taishin", "post", "wise", "etherfi", "paypal"].includes(bank) &&
				(await access(storageState).then(
					() => true,
					() => false
				));
			if (hasState) {
				browser = await chromium.launch({ executablePath, headless: true, timeout: 20_000, env: browserEnv() });
				context = await browser.newContext({ storageState, locale: "zh-TW", acceptDownloads: report });
			} else {
				progress?.("device_profile");
				context = await openBank(directory, bank, executablePath, true, report);
			}
			if (verification?.signal.aborted) return { status: "skipped", detail: "已取消同步" };
			verification?.signal.addEventListener("abort", cancel, { once: true });
			const observeDialogs = (tab: Page) =>
				tab.on("dialog", async dialog => {
					progress?.("screen_unexpected", { expected: "銀行登入與明細查詢正常回應", observed: dialog.message().slice(0, 340) });
					await dialog.dismiss().catch(() => {});
				});
			context.pages().forEach(observeDialogs);
			context.on("page", observeDialogs);
			const page = context.pages()[0] ?? (await context.newPage());
			if (bank === "paypal") {
				const credentials = verification?.credentials?.();
				const passkey = credentials?.passkey;
				if (passkey) {
					if (passkey.rpId !== "www.paypal.com" || !verification?.saveCredentials) return { status: "error", detail: "PayPal Passkey 網域或憑證儲存狀態不符", requiresAuthorization: true };
					removePasskey = await installSavedPasskey(page, passkey, counter => {
						passkey.counter = Math.max(passkey.counter, counter);
						verification.saveCredentials!({ ...credentials, passkey });
						progress?.("passkey_requested", { expected: "PayPal 既有 Passkey、官方驗證請求", observed: "已使用儲存的 Passkey 回應驗證並加密保存計數" });
					});
				}
			}
			if (bank === "cathay") await prepareCathayNotices(page, progress);
			if (bank === "chinatrust") await page.setViewportSize({ width: 1440, height: 1000 });
			if (report) {
				await page.goto(bank === "paypal" ? "https://www.paypal.com/reports/accountStatements" : bankUrls[bank], { waitUntil: "domcontentloaded", timeout: 17_000 });
				if (trustedBankUrl(bank, page.url())) progress?.("portal_ready");
				const result = await readDigitalReport(page, bank, verification, progress, range);
				if ("statement" in result) {
					if (hasState) await persistBrowserState(context, storageState);
					return result;
				}
				return external ? external(bank, verification, progress) : result;
			}
			if (!menuText) return { status: "error", detail: "未設定此來源的明細頁" };
			await page.goto(bank === "line" ? new URL("/transaction", bankUrls[bank]).href : bankUrls[bank], { waitUntil: "domcontentloaded", timeout: 17_000 });
			if (bank === "chinatrust" || bank === "line" || bank === "post") {
				await page.waitForLoadState("load", { timeout: 15000 });
				await page.waitForLoadState("networkidle", { timeout: 7000 }).catch(() => {});
			}
			await page.locator("body").waitFor({ timeout: 7000 });
			if (!trustedBankUrl(bank, page.url())) {
				progress?.("portal_untrusted");
				return { status: "error", detail: "網銀導向未驗證的網址" };
			}
			progress?.("portal_ready");
			if (bank === "post" && !(await preparePostLogin(page, progress))) return { status: "error", detail: "無法關閉網路郵局公告" };
			let portal = page;
			const ready = (tab: Page) =>
				bank === "post"
					? tab.getByText("資產總覽", { exact: true }).and(tab.locator("a")).filter({ visible: true })
					: bank === "taishin"
						? tab.getByText("臺幣活存帳戶", { exact: true })
						: bank === "chinatrust"
							? tab.getByRole("link", { name: "臺幣/轉帳", exact: true })
							: bank === "line"
								? tab.locator("#account-dropdown")
								: tab.getByText(menuText, { exact: true }).filter({ visible: true }).first();
			const login = (tab: Page) => tab.locator(bank === "post" ? "#userPWD_1_Input:visible" : "input[type=password]:visible").first();
			await ready(page)
				.or(login(page))
				.first()
				.waitFor({ timeout: 10_000 })
				.catch(() => {});
			if (await login(page).isVisible()) {
				const credentials = verification?.credentials?.();
				if (!verification || !credentials) {
					progress?.("credentials_missing");
					return { status: "error", detail: "銀行登入或裝置驗證未完成" };
				}
				if (!(await loginAtBank(page, bank, credentials, verification))) {
					return { status: "error", detail: "銀行登入或裝置驗證未完成" };
				}
				if (bank === "chinatrust") {
					const confirmation = page.getByText("確認登入", { exact: true }).filter({ visible: true });
					await confirmation
						.or(ready(page))
						.first()
						.waitFor({ timeout: 12000 })
						.catch(() => {});
					if ((await confirmation.count()) === 1 && /您可能先前未正常登出/.test(await page.locator("body").innerText())) {
						await confirmation.click({ timeout: 6000 });
						progress?.("login_confirmed", { expected: "確認登入", observed: "確認登入" });
					}
					const tab = context.pages().find(tab => tab !== page && /^https:/.test(tab.url()) && trustedBankUrl(bank, tab.url()));
					if (tab) portal = tab;
				}
				if (bank === "line") {
					const failure = portal.getByRole("heading", { name: /無效的使用者代號或密碼|登入失敗|密碼錯誤/ });
					await portal
						.getByText("登出", { exact: true })
						.filter({ visible: true })
						.or(failure)
						.first()
						.waitFor({ timeout: 12000 })
						.catch(() => {});
					if (await failure.count()) {
						await unexpectedBankScreen(portal, progress, "LINE Bank 登入成功後顯示登出");
						return { status: "error", detail: (await failure.first().innerText()).slice(0, 160), requiresAuthorization: true };
					}
					await portal
						.locator('a[href="/transaction"]')
						.filter({ visible: true })
						.first()
						.waitFor({ timeout: 10_000 })
						.catch(() => {});
					if (!trustedBankUrl(bank, portal.url())) return { status: "error", detail: "網銀導向未驗證的網址" };
					if (!(await continueBankVerification(portal, bank, verification))) return { status: "error", detail: "銀行登入或裝置驗證未完成" };
					await portal.goto(new URL("/transaction", bankUrls[bank]).href, { waitUntil: "domcontentloaded", timeout: 13_000 });
				} else {
					await portal
						.locator('input[autocomplete="one-time-code"], input[id*="otp" i], input[name*="otp" i]')
						.filter({ visible: true })
						.first()
						.or(ready(portal))
						.first()
						.waitFor({ timeout: 10_000 })
						.catch(() => {});
					if (!(await continueBankVerification(portal, bank, verification))) return { status: "error", detail: "銀行登入或裝置驗證未完成" };
					if (bank === "cathay") {
						const skipTrust = portal.getByRole("button", { name: "暫時不用", exact: true }).filter({ visible: true });
						await skipTrust
							.or(ready(portal))
							.first()
							.waitFor({ timeout: 9000 })
							.catch(() => {});
						if ((await skipTrust.count()) === 1) {
							await skipTrust.click({ timeout: 6000 });
							progress?.("trust_deferred", { expected: "暫時不用", observed: "暫時不用" });
						}
					}
				}
			}
			await ready(portal)
				.waitFor({ timeout: 10_000 })
				.catch(() => {});
			if (!trustedBankUrl(bank, portal.url())) {
				progress?.("portal_untrusted");
				return { status: "error", detail: "網銀導向未驗證的網址" };
			}
			const hasAccountPage = await ready(portal)
				.isVisible()
				.catch(() => false);
			const accountPageTitle =
				bank === "post"
					? "資產總覽"
					: bank === "taishin"
						? "臺幣活存帳戶"
						: bank === "chinatrust"
							? "臺幣/轉帳"
							: bank === "line"
								? "帳戶選擇欄位"
								: menuText.source.replace(/[\^$()]/g, "").replaceAll("|", "／");
			if ((await login(portal).isVisible()) || (["cathay", "chinatrust", "line", "taishin", "post"].includes(bank) && !hasAccountPage)) {
				await unexpectedBankScreen(portal, progress, bank === "chinatrust" ? "臺幣/轉帳" : accountPageTitle);
				return { status: "error", detail: "銀行登入或裝置驗證未完成" };
			}
			if (hasAccountPage) progress?.("login_ready", { expected: accountPageTitle, observed: bank === "line" ? accountPageTitle : (await ready(portal).innerText()).trim() });
			if (bank !== "line" && bank !== "chinatrust" && bank !== "taishin" && bank !== "post" && hasAccountPage) await ready(portal).click({ timeout: 4000 });
			if (bank === "cathay") {
				const deposits = await readCathayStatement(portal, progress, range);
				if (!("statement" in deposits)) return deposits;
				// Cards are separate accounts: a card page this reader cannot verify yet (for example a foreign-currency
				// bill) must not discard the complete deposit statement. The timeline shows that the cards were skipped.
				const cards = await readCathayCards(portal, progress, range).catch((error: unknown) => {
					progress?.("part_skipped", { expected: "國泰信用卡帳單、未出帳與授權明細", observed: (error instanceof Error ? error.message : "信用卡讀取失敗").slice(0, 300) });
					return undefined;
				});
				if (!cards) return deposits;
				return { statement: { accounts: [...deposits.statement.accounts, ...cards.accounts], transactions: [...deposits.statement.transactions, ...cards.transactions] } };
			}
			if (bank === "chinatrust") return await readChinatrustStatement(portal, progress, range);
			if (bank === "line") return await readLineStatement(portal, progress, range);
			if (bank === "taishin") return await readTaishinStatement(portal, progress, range);
			if (bank === "post") return await readPostStatement(portal, progress, range);
			progress?.("statement_read");
			const account = portal.getByRole("combobox", { name: /帳戶|帳號/ }).first();
			if (await account.isVisible().catch(() => false)) {
				const options = account.locator("option[value]:not([value='']):not([disabled])");
				if ((await options.count()) > 1) return { status: "error", detail: "有多個帳戶，需分別對應明細" };
				if ((await options.count()) === 1) await account.selectOption({ index: (await account.locator("option").count()) - 1 });
			}
			const search = portal
				.locator("button")
				.filter({ hasText: /^(查詢|搜尋)$/ })
				.filter({ visible: true })
				.first();
			if (await search.isVisible().catch(() => false)) await search.click({ timeout: 7500 });
			let rows = await findTable(portal);
			if (!rows?.length) {
				const grid = portal
					.locator("table:visible")
					.filter({ hasText: /摘要|交易內容|交易說明/ })
					.first();
				await grid.waitFor({ timeout: 8500 }).catch(() => {});
				rows = await findTable(portal);
			}
			if (!rows?.length) {
				await unexpectedBankScreen(portal, progress, "交易日期、摘要與金額的交易明細表");
				return { status: "error", detail: "網銀未提供可驗證的明細資料" };
			}
			const latest = rows.toSorted((a, b) => b.date.localeCompare(a.date))[0];
			const statement = bankStatement({
				accounts: [{ key: "default-twd", name: "臺幣帳戶", currency: "TWD", balanceMinor: latest.balanceMinor }],
				transactions: rows.map(({ balanceMinor: _, ...row }) => ({ ...row, account: "default-twd", posted: row.date }))
			});
			if (hasState) await persistBrowserState(context, storageState);
			return { statement } satisfies BankOutcome;
		} catch {
			await context
				?.pages()[0]
				?.screenshot({ path: join(directory, bank, "last-error.png") })
				.catch(() => {});
			const page = context?.pages().find(page => trustedBankUrl(bank, page.url()));
			if (page) await unexpectedBankScreen(page, progress, "網銀登入與明細查詢").catch(() => {});
			return { status: "error", detail: "網銀明細讀取失敗，請查看銀行畫面回應" };
		} finally {
			if (unexpected && context) {
				const page = context.pages().find(tab => trustedBankUrl(bank, tab.url()));
				if (page) {
					await page.screenshot({ path: join(directory, bank, "last-error.png"), timeout: 5000 }).catch(() => {});
					const frames = await Promise.all(
						page.frames().map(frame =>
							frame
								.locator("body")
								.evaluate(el => ({
									headings: [...el.querySelectorAll("h1,h2,h3")].filter(e => e.getClientRects().length).map(e => e.textContent?.trim()),
									inputs: [...el.querySelectorAll("input")].filter(e => e.getClientRects().length).map(e => ({ id: e.id, name: e.name, type: e.type, placeholder: e.placeholder })),
									actions: [...el.querySelectorAll("button,a")]
										.filter(e => e.getClientRects().length)
										.map(e => e.textContent?.trim())
										.filter(Boolean)
										.slice(0, 80)
								}))
								.catch(() => undefined)
						)
					);
					await writeFile(join(directory, bank, "last-error-controls.json"), JSON.stringify({ at: Date.now(), frames }), { mode: 0o600 }).catch(() => {});
					await chmod(join(directory, bank, "last-error.png"), 0o600).catch(() => {});
				}
			}
			verification?.signal.removeEventListener("abort", cancel);
			if (bank === "chinatrust" && context) {
				const tab = context.pages().find(tab => trustedBankUrl(bank, tab.url()) && new URL(tab.url()).pathname.startsWith("/twrbc/"));
				if (tab) {
					const logout = tab.getByText("登出", { exact: true }).filter({ visible: true });
					if ((await logout.count()) === 1) await logout.click({ timeout: 4000 }).catch(() => {});
				}
			}
			if (bank === "post" && context) {
				const tab = context.pages().find(tab => trustedBankUrl(bank, tab.url()) && new URL(tab.url()).pathname === "/pst/index.html");
				if (tab) {
					try {
						await tab.getByText("登出", { exact: true }).and(tab.locator("a")).filter({ visible: true }).click({ timeout: 5000 });
						await tab.getByText("確定登出系統？", { exact: true }).waitFor({ timeout: 5000 });
						await tab.getByText("確定", { exact: true }).filter({ visible: true }).click({ timeout: 5000 });
						await tab.waitForURL(url => url.pathname === "/pst/home.html", { timeout: 8000 });
						progress?.("bank_logout", { expected: "登出、回到網路郵局首頁", observed: "已結束此次網路郵局登入" });
					} catch {
						await unexpectedBankScreen(tab, progress, "網路郵局正常登出").catch(() => {});
					}
				}
			}
			try {
				await removePasskey?.();
			} finally {
				await context?.close().catch(() => {});
				await browser?.close().catch(() => {});
			}
		}
	};
}
