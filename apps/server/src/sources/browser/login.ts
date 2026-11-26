import type { Locator, Page } from "playwright-core";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { bankUrls, type BankId } from "../registry.ts";
import type { Verification } from "../../sync/jobs.ts";
import type { BankCredentials } from "../../storage/vault.ts";
import { loginEtherfi } from "../etherfi/login.ts";
import { freshTotp } from "../../lib/totp.ts";
import { verifyWise } from "../reports/wiseVerification.ts";

const loginText = /^(登入|登\s+入|登入 \/ Log in|Log in|Log In|Sign in|下一步|Next)$/;
const controls = (scope: Page | Locator, pattern: RegExp) =>
	scope
		.getByRole("button", { name: pattern })
		.or(scope.getByRole("link", { name: pattern }))
		.filter({ visible: true });
const field = (page: Page, selector: string) => page.locator(selector).filter({ visible: true });
const textAction = (page: Page) => controls(page, loginText);
const coordinates = {
	cathay: ["#CustID", "#UserIdKeyin", "#PasswordKeyin"],
	chinatrust: ["input[name=personalId]", "input[name=userId]", "input[name=password]"],
	line: ["#nationalId", "#userId", "#pw"],
	taishin: ['input[placeholder="請輸入你的身分證字號"]', 'input[placeholder^="代號為英文"]', 'input[placeholder^="密碼為英文"]'],
	post: ["#cifID", "#userID_1_Input", "#userPWD_1_Input"]
} as const;

export function trustedBankUrl(bank: BankId, url: string) {
	const parsed = new URL(url);
	const expected = new URL(bankUrls[bank]).hostname.replace(/^(www|ipost|accessibility)\./, "");
	return parsed.protocol === "https:" && (parsed.hostname === expected || parsed.hostname.endsWith(`.${expected}`));
}

async function imageChallenge(input: Locator, picture: Locator, verification: Verification) {
	if ((await input.count()) !== 1 || (await picture.count()) !== 1) {
		verification.step?.("screen_unexpected", { expected: "圖形驗證碼欄位與圖片" });
		return false;
	}
	await picture.evaluate(
		async (el: HTMLImageElement) => {
			await el.decode();
		},
		undefined,
		{ timeout: 6000 }
	);
	verification.step?.("image_ready", { expected: "圖形驗證碼欄位與圖片", observed: (await input.getAttribute("placeholder")) ?? "已找到圖形驗證欄位與圖片" });
	const size = await picture.boundingBox();
	if (!size || size.width > 520 || size.height > 200) return false;
	const image = await picture.screenshot({ type: "png", timeout: 6000, animations: "disabled" });
	if (image.length > 256_000) return false;
	let answer: string | undefined;
	try { answer = await verification.ask({ kind: "image", image }); }
	finally { image.fill(0); }
	if (!answer) return false;
	await input.fill(answer, { timeout: 5000 });
	return true;
}

const otpSelector = [
	'input[autocomplete="one-time-code"]',
	'input[name*="otp" i]',
	'input[id*="otp" i]',
	'input[name*="sms" i]',
	'input[id*="sms" i]',
	'input[placeholder*="簡訊驗證碼"]',
	'input[placeholder*="簡訊密碼"]',
	'input[placeholder*="動態密碼"]',
	'input[aria-label*="簡訊驗證碼"]',
	'input[aria-label*="verification code" i]'
].join(", ");
const otpSend = /^(?:(?:發送|傳送|取得|獲取)(?:簡訊(?:驗證碼|密碼|\s*OTP)?|驗證碼|動態密碼|\s*OTP)|Send (?:a )?code|Text me a code)$/i;
const otpSubmit = /^(確認|確定|送出|驗證|下一步|確認送出|確認驗證|Verify|Continue|Submit|Confirm)$/i;
const smsContext = /簡訊驗證|簡訊動態密碼|簡訊密碼|SMS code|text message|verification code/i;
const sentText = /(?:簡訊|驗證碼|動態密碼)\s*(?:已(?:成功)?(?:發送|傳送|寄出)|發送成功)|(?:已(?:成功)?(?:發送|傳送|寄出))\s*(?:簡訊|驗證碼|動態密碼)|(?:we (?:have )?sent|code (?:was|has been) sent)/i;
const cathayVerification = "登入兩步驟驗證";
const cathaySend = "發送驗證碼";
const cathaySent = "已傳送簡訊動態密碼";
const cathayLogin = "CUBE 網路銀行";

export async function unexpectedBankScreen(page: Page, progress: SyncStepReporter | undefined, expected: string) {
	if (!progress) return;
	const lines = await page
		.locator("body")
		.evaluate(
			body => {
				if (!(body instanceof HTMLElement)) return [];
				const dialogs = Array.from(body.querySelectorAll<HTMLElement>("[role=dialog], dialog[open], [aria-modal=true]"))
					.filter(el => el.getClientRects().length && getComputedStyle(el).visibility === "visible")
					.map(el => el.innerText.trim())
					.filter(text => text.length <= 250);
				const columns = Array.from(body.querySelectorAll<HTMLTableElement>("table"))
					.filter(el => el.getClientRects().length && getComputedStyle(el).visibility === "visible")
					.map(table =>
						Array.from(table.querySelectorAll<HTMLElement>("th"))
							.filter(el => el.getClientRects().length)
							.map(el => el.innerText.trim())
							.filter(Boolean)
							.join("、")
					)
					.filter(Boolean)
					.map(text => "明細欄位：" + text);
				const notices = Array.from(body.querySelectorAll<HTMLElement>("h1, h2, h3, [role=alert], [aria-live=assertive], [data-btn-word]"))
					.filter(el => el.getClientRects().length && getComputedStyle(el).visibility === "visible")
					.map(el => el.dataset.btnWord ?? el.innerText);
				const promptLines = body.innerText
					.split(/\r?\n/)
					.filter(line =>
						/您已在其它裝置|前次未正常登出|請關閉視窗|必填欄位|請輸入|回應說明|回應代碼|APP-\d+|登入兩步驟驗證|信任清單|驗證碼|簡訊|密碼錯誤|驗證失敗|登入失敗|無法登入|尚未授權|Passkey|verification code|incorrect password|sign.in failed|Access denied|Turnstile error|Captcha verification failed|We couldn't log you in|that email or password didn't work|安全驗證|匯出失敗|查無明細|查詢失敗/i.test(
							line
						)
					);
				return [...new Set([...dialogs, ...promptLines, ...columns, ...notices].map(line => line.trim()).filter(line => line && line.length <= 140))].slice(0, 5);
			},
			undefined,
			{ timeout: 2500 }
		)
		.catch(() => []);
	const observed = lines.join("\n").slice(0, 340);
	progress("screen_unexpected", { expected, observed: observed || undefined });
}

export async function continueBankVerification(page: Page, bank: BankId, verification: Verification) {
	if (!trustedBankUrl(bank, page.url())) return false;
	if (bank === "wise") {
		const result = await verifyWise(page, verification, expected => unexpectedBankScreen(page, verification.step, expected));
		if (result !== undefined) return result;
	}
	const content = page.locator("body");
	const body = await content.innerText({ timeout: 4500 });
	if (bank === "paypal" && /驗證應用程式|authenticator app/i.test(body)) {
		const input = field(page, 'input[autocomplete="one-time-code"], input[name="security_code"], input[id="security_code"], input[type="tel"]');
		await input.first().waitFor({ timeout: 10000 }).catch(() => {});
		if ((await input.count()) !== 1 || !(await input.isEnabled())) {
			await unexpectedBankScreen(page, verification.step, "PayPal 驗證應用程式的六碼代碼欄位");
			return false;
		}
		const uri = verification.credentials?.()?.otpauth;
		const answer = uri ? await freshTotp(uri, verification.signal) : await verification.ask({ kind: "totp" });
		if (uri) verification.step?.("totp_generated", { expected: "驗證應用程式代碼", observed: "已使用加密憑證庫中的 OTPauth 產生本次代碼" });
		if (!answer || !trustedBankUrl(bank, page.url())) return false;
		await input.fill(answer);
		const submit = controls(page, /^(確認|確定|驗證|繼續|送出|Confirm|Verify|Continue|Submit)$/i);
		if ((await submit.count()) !== 1) {
			await unexpectedBankScreen(page, verification.step, "PayPal 驗證器代碼送出按鈕");
			return false;
		}
		await submit.click();
		verification.step?.("answer_forwarded", { expected: "驗證器代碼、送出驗證", observed: "已將驗證器代碼送給 PayPal" });
		return input.waitFor({ state: "hidden", timeout: 20000 }).then(() => true, () => false);
	}
	const sms = smsContext.test(body);
	const isCathayPage = bank === "cathay" && (await page.getByText(cathayVerification, { exact: true }).filter({ visible: true }).count()) === 1;
	const primaryInput = field(page, otpSelector);
	const alternateInput = field(page, 'input[placeholder*="驗證碼"], input[aria-label*="驗證碼"]');
	// A one-time code is only requested from a known login or report flow with an identifiable input.
	if (sms || isCathayPage || (await primaryInput.count()) > 0) {
		if (bank === "cathay" && !isCathayPage) {
			await unexpectedBankScreen(page, verification.step, cathayVerification);
			return false;
		}
		if (isCathayPage) verification.step?.("sms_page_ready", { expected: cathayVerification, observed: cathayVerification });
		const sender = isCathayPage ? field(page, `#js-otp-send[data-btn-word="${cathaySend}"]`) : controls(page, otpSend);
		const confirmation = isCathayPage ? new RegExp(cathaySent) : sentText;
		let reported = confirmation.test(body);
		if (isCathayPage && !reported && ((await sender.count()) !== 1 || !(await sender.evaluate((el, text) => getComputedStyle(el, "::before").content === JSON.stringify(text), cathaySend)))) {
			await unexpectedBankScreen(page, verification.step, cathaySend);
			return false;
		}
		if (!reported && (await sender.count()) === 1 && (await sender.isEnabled())) {
			await sender.click({ timeout: 6000 });
			verification.step?.("sms_requested", isCathayPage ? { expected: cathaySend, observed: cathaySend } : undefined);
			reported = await page
				.waitForFunction(source => new RegExp(source, "i").test(document.body.innerText), confirmation.source, { timeout: 5000 })
				.then(
					() => true,
					() => false
				);
		}
		verification.step?.(reported ? "sms_reported" : "sms_unconfirmed", isCathayPage && reported ? { expected: cathaySent, observed: cathaySent } : undefined);
		if (isCathayPage && !reported) {
			await unexpectedBankScreen(page, verification.step, cathaySent);
			return false;
		}
		const candidate = sms ? primaryInput.or(alternateInput) : primaryInput;
		await candidate
			.first()
			.waitFor({ timeout: 4500 })
			.catch(() => {});
		const input = (await primaryInput.count()) > 0 ? primaryInput : candidate;
		const count = await input.count();
		if (count !== 1 && (count < 4 || count > 8 || (await input.locator("xpath=self::*[@maxlength='1']").count()) !== count)) {
			verification.step?.("sms_input_missing");
			await unexpectedBankScreen(page, verification.step, "可輸入簡訊驗證碼的欄位");
			return false;
		}
		const remaining = isCathayPage ? (await content.innerText({ timeout: 3500 })).match(/簡訊動態密碼失效時間剩\s*(\d{1,2}):(\d{2})/) : null;
		const expiresInMs = remaining ? (Number(remaining[1]) * 60 + Number(remaining[2])) * 1000 : undefined;
		const answer = await verification.ask({ kind: "sms", expiresInMs });
		if (!answer || !trustedBankUrl(bank, page.url())) return false;
		if (count === 1) await input.fill(answer, { timeout: 6000 });
		else {
			if (answer.length !== count) return false;
			for (let i = 0; i < count; i++) await input.nth(i).fill(answer[i], { timeout: 4000 });
		}
		if ((await input.count()) === 0) return true;
		const container = input.first().locator("xpath=ancestor::*[self::form or @role='dialog' or @aria-modal='true'][1]");
		const near = controls(container, otpSubmit);
		const submit = isCathayPage ? controls(page, /^確定$/) : (await near.count()) === 1 ? near : controls(page, otpSubmit);
		if (isCathayPage && (await submit.count()) !== 1) {
			await unexpectedBankScreen(page, verification.step, "確定");
			return false;
		}
		if ((await submit.count()) === 1) await submit.click({ timeout: 6000 });
		else if (count === 1 && (await container.count()) === 1) await input.press("Enter", { timeout: 6000 });
		else if ((await input.count()) > 0) return false;
		verification.step?.("answer_forwarded", isCathayPage ? { expected: "確定", observed: "確定" } : undefined);
		return true;
	}
	if (/開啟.*(?:App|應用程式).*核准|核准此登入|Approve.*(?:app|device)|Check your (?:Wise|PayPal) app|確認新裝置/i.test(body)) return Boolean(await verification.ask({ kind: "app" }));
	return true;
}

async function enter(fields: Locator[], values: string[], activate = false) {
	for (let i = 0; i < fields.length; i++) {
		if ((await fields[i].count()) !== 1) return false;
		if (activate) await fields[i].click({ timeout: 6000 });
		await fields[i].fill(values[i], { timeout: 6000 });
	}
	return true;
}

export async function dismissPostNotice(page: Page, progress?: SyncStepReporter) {
	const notice = page.locator(".ngdialog:visible").filter({ hasText: "請勿依他人指示操作，以維護帳戶安全。" });
	if ((await notice.count()) === 1) {
		const close = notice.getByRole("button", { name: "關閉", exact: true });
		if ((await close.count()) !== 1) return false;
		await close.click({ timeout: 5000 });
		await notice.waitFor({ state: "hidden", timeout: 5000 });
		progress?.("notice_dismissed", { expected: "防詐公告、關閉", observed: "已關閉防詐公告" });
	}
	return true;
}

export async function preparePostLogin(page: Page, progress?: SyncStepReporter) {
	if (!(await dismissPostNotice(page, progress))) return false;
	const text = await page.locator("body").innerText();
	if (/您已在其它裝置上登入\s*或\s*前次未正常登出/.test(text)) {
		const logout = page.getByText("登出", { exact: true }).filter({ visible: true });
		if ((await logout.count()) !== 1) return false;
		await logout.click({ timeout: 6000 });
		await page.locator("#userPWD_1_Input:visible").waitFor({ timeout: 15000 });
		progress?.("login_confirmed", { expected: "前次未正常登出、登出", observed: "已結束舊的郵局工作階段並回到登入表單" });
	}
	return true;
}

export async function loginAtBank(page: Page, bank: BankId, credentials: BankCredentials, verification: Verification) {
	if (!trustedBankUrl(bank, page.url()) || !credentials.username) return false;
	if (bank === "etherfi") return loginEtherfi(page, credentials, verification);
	if (bank === "paypal" || bank === "wise") {
		if (!credentials.password) return false;
		const email = field(page, bank === "paypal" ? "#email" : 'input[type=email], input[autocomplete="username"]');
		const password = field(page, bank === "paypal" ? "#password" : "input[type=password]");
		if ((await email.count()) > 0 && (await email.inputValue()) !== credentials.username && !(await enter([email], [credentials.username]))) return false;
		if ((await email.count()) === 0 && (await password.count()) === 0) return false;
		if ((await password.count()) === 0) {
			const next = bank === "paypal" ? field(page, "#btnNext") : textAction(page);
			if ((await next.count()) !== 1) return false;
			await next.click({ timeout: 6000 });
			await password.waitFor({ timeout: 9000 });
		}
		if (!trustedBankUrl(bank, page.url()) || !(await enter([password], [credentials.password]))) return false;
		const submit = bank === "paypal" ? field(page, "#btnLogin") : page.getByRole("button", { name: /^(Done|Log in|登入)$/ }).filter({ visible: true });
		if ((await submit.count()) !== 1) return false;
		await submit.click({ timeout: 6500 });
		verification.step?.("login_submitted");
		return true;
	}
	if (!(bank in coordinates) || !credentials.identity || !credentials.password) return false;
	if (bank === "cathay" && (await page.getByText(cathayLogin, { exact: true }).filter({ visible: true }).count()) !== 1) {
		await unexpectedBankScreen(page, verification.step, cathayLogin);
		return false;
	}
	if (bank === "taishin" && (await page.getByText("登入你的Richart", { exact: true }).filter({ visible: true }).count()) !== 1) {
		await unexpectedBankScreen(page, verification.step, "登入你的Richart");
		return false;
	}
	if (bank === "chinatrust") {
		const header = field(page, "#btnHeaderLogin");
		if ((await header.count()) !== 1) {
			await unexpectedBankScreen(page, verification.step, "中國信託首頁登入入口");
			return false;
		}
		await header.click({ timeout: 5000 });
		await page.waitForFunction(
			() => {
				const button = document.querySelector("#btnGeneralLogin");
				const rect = button?.getBoundingClientRect();
				return rect && rect.top > 60 && rect.bottom < window.innerHeight;
			},
			undefined,
			{ timeout: 5000 }
		);
		await field(page, "#btnGeneralLogin").click({ trial: true, timeout: 7000 });
	}
	if (bank === "post" && !(await dismissPostNotice(page, verification.step))) return false;
	const names = coordinates[bank as keyof typeof coordinates];
	const submit =
		bank === "line"
			? page.getByRole("button", { name: "登入友善網路銀行", exact: true }).filter({ visible: true })
			: bank === "chinatrust"
				? field(page, "#btnGeneralLogin")
				: bank === "post"
					? field(page, "#tab1 a[ng-click^='loginCheck(']").filter({ hasText: loginText })
					: textAction(page);
	if (
		!(await enter(
			names.map(name => field(page, name)),
			[credentials.identity, credentials.username, credentials.password],
			bank === "chinatrust" || bank === "line"
		))
	) {
		await unexpectedBankScreen(page, verification.step, "銀行帳密欄位");
		return false;
	}
	if (bank === "taishin") {
		const input = field(page, 'input[placeholder="輸入右方數字"]');
		const picture = page.locator('.form-group:has(input[placeholder="輸入右方數字"]) img').filter({ visible: true });
		if (!(await imageChallenge(input, picture, verification))) return false;
	}
	if (bank === "post" && !(await imageChallenge(field(page, '#tab1 input[name="captcha"]'), field(page, '#tab1 img[src*="jcaptcha"]'), verification))) return false;
	if (bank === "post" && !(await dismissPostNotice(page, verification.step))) return false;
	if (!trustedBankUrl(bank, page.url())) return false;
	if ((await submit.count()) !== 1) {
		await unexpectedBankScreen(page, verification.step, "登入");
		return false;
	}
	await submit.click({ timeout: 7500 });
	verification.step?.("login_submitted", bank === "cathay" ? { expected: cathayLogin, observed: cathayLogin } : undefined);
	return true;
}
