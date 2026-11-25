import type { Locator, Page } from "playwright-core";
import { bankUrls, type BankId } from "./bankSync.ts";
import type { Verification } from "./syncJobs.ts";
import type { BankCredentials } from "./vault.ts";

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
	if ((await input.count()) !== 1 || (await picture.count()) !== 1) return false;
	await picture.evaluate(
		async (el: HTMLImageElement) => {
			await el.decode();
		},
		undefined,
		{ timeout: 6000 }
	);
	const size = await picture.boundingBox();
	if (!size || size.width > 520 || size.height > 200) return false;
	const image = await picture.screenshot({ type: "png", timeout: 6000, animations: "disabled" });
	if (image.length > 256_000) return false;
	const answer = await verification.ask({ kind: "image", image });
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

export async function continueBankVerification(page: Page, bank: BankId, verification: Verification) {
	if (!trustedBankUrl(bank, page.url())) return false;
	const content = page.locator("body");
	const body = await content.innerText({ timeout: 4500 });
	const sms = smsContext.test(body);
	const primaryInput = field(page, otpSelector);
	const alternateInput = field(page, 'input[placeholder*="驗證碼"], input[aria-label*="驗證碼"]');
	// A one-time code is only requested from a known login or report flow with an identifiable input.
	if (sms || (await primaryInput.count()) > 0) {
		const sender = controls(page, otpSend);
		let reported = sentText.test(body);
		if (!reported && (await sender.count()) === 1 && (await sender.isEnabled())) {
			await sender.click({ timeout: 6000 });
			verification.step?.("sms_requested");
			reported = await page
				.waitForFunction(source => new RegExp(source, "i").test(document.body.innerText), sentText.source, { timeout: 1800 })
				.then(
					() => true,
					() => false
				);
		}
		verification.step?.(reported ? "sms_reported" : "sms_unconfirmed");
		const candidate = sms ? primaryInput.or(alternateInput) : primaryInput;
		await candidate
			.first()
			.waitFor({ timeout: 4500 })
			.catch(() => {});
		const input = (await primaryInput.count()) > 0 ? primaryInput : candidate;
		const count = await input.count();
		if (count !== 1 && (count < 4 || count > 8 || (await input.locator("xpath=self::*[@maxlength='1']").count()) !== count)) {
			verification.step?.("sms_input_missing");
			return false;
		}
		const answer = await verification.ask({ kind: "sms" });
		if (!answer || !trustedBankUrl(bank, page.url())) return false;
		if (count === 1) await input.fill(answer, { timeout: 6000 });
		else {
			if (answer.length !== count) return false;
			for (let i = 0; i < count; i++) await input.nth(i).fill(answer[i], { timeout: 4000 });
		}
		if ((await input.count()) === 0) return true;
		const container = input.first().locator("xpath=ancestor::*[self::form or @role='dialog' or @aria-modal='true'][1]");
		const near = controls(container, otpSubmit);
		const submit = (await near.count()) === 1 ? near : controls(page, otpSubmit);
		if ((await submit.count()) === 1) await submit.click({ timeout: 6000 });
		else if (count === 1 && (await container.count()) === 1) await input.press("Enter", { timeout: 6000 });
		else if ((await input.count()) > 0) return false;
		verification.step?.("answer_forwarded");
		return true;
	}
	if (/開啟.*(?:App|應用程式).*核准|核准此登入|Approve.*(?:app|device)|Check your (?:Wise|PayPal) app|確認新裝置/i.test(body)) return Boolean(await verification.ask({ kind: "app" }));
	return true;
}

async function enter(fields: Locator[], values: string[]) {
	for (let i = 0; i < fields.length; i++) {
		if ((await fields[i].count()) !== 1) return false;
		await fields[i].fill(values[i], { timeout: 6000 });
	}
	return true;
}

export async function loginAtBank(page: Page, bank: BankId, credentials: BankCredentials, verification: Verification) {
	if (!trustedBankUrl(bank, page.url()) || !credentials.username) return false;
	if (bank === "paypal" || bank === "wise") {
		if (!credentials.password) return false;
		const email = field(page, bank === "paypal" ? "#email" : 'input[type=email], input[autocomplete="username"]');
		const password = field(page, bank === "paypal" ? "#password" : "input[type=password]");
		if (!(await enter([email], [credentials.username]))) return false;
		if ((await password.count()) === 0) {
			const next = bank === "paypal" ? field(page, "#btnNext") : textAction(page);
			if ((await next.count()) !== 1) return false;
			await next.click({ timeout: 6000 });
			await password.waitFor({ timeout: 9000 });
		}
		if (!trustedBankUrl(bank, page.url()) || !(await enter([password], [credentials.password]))) return false;
		const submit = bank === "paypal" ? field(page, "#btnLogin") : textAction(page);
		if ((await submit.count()) !== 1) return false;
		await submit.click({ timeout: 6500 });
		verification.step?.("login_submitted");
		return true;
	}
	if (!(bank in coordinates) || !credentials.identity || !credentials.password) return false;
	const names = coordinates[bank as keyof typeof coordinates];
	const submit = bank === "chinatrust" ? field(page, "#btnGeneralLogin") : bank === "post" ? field(page, "#tab1 a[ng-click^='loginCheck(']").filter({ hasText: loginText }) : textAction(page);
	if (
		!(await enter(
			names.map(name => field(page, name)),
			[credentials.identity, credentials.username, credentials.password]
		))
	)
		return false;
	if (bank === "taishin") {
		const input = field(page, 'input[placeholder="輸入右方數字"]');
		const picture = page.locator('.form-group:has(input[placeholder="輸入右方數字"]) img').filter({ visible: true });
		if (!(await imageChallenge(input, picture, verification))) return false;
	}
	if (bank === "post" && !(await imageChallenge(field(page, '#tab1 input[name="captcha"]'), field(page, '#tab1 img[src*="jcaptcha"]'), verification))) return false;
	if ((await submit.count()) !== 1 || !trustedBankUrl(bank, page.url())) return false;
	await submit.click({ timeout: 7500 });
	verification.step?.("login_submitted");
	return true;
}
