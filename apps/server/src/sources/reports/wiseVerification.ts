import { freshTotp } from "../../lib/totp.ts";
import type { Page } from "playwright-core";
import type { Verification } from "../../sync/jobs.ts";

export async function verifyWise(page: Page, verification: Verification, unexpected: (expected: string) => Promise<void>): Promise<boolean | undefined> {
	let text = await page.locator("body").innerText();
	if (/Check your authenticator app/.test(text) && verification.credentials?.()?.otpauth) {
		const input = page.locator('input[id^="code-"]:visible');
		await input.waitFor({ timeout: 10000 });
		const code = await freshTotp(verification.credentials()!.otpauth!, verification.signal);
		await input.fill(code);
		verification.step?.("totp_generated", { expected: "Check your authenticator app", observed: "已使用加密憑證庫中的 OTPauth 產生本次代碼" });
		await page.getByRole("button", { name: "Done", exact: true }).click();
		verification.step?.("answer_forwarded", { expected: "Done", observed: "已送出驗證器代碼" });
		const finished = await page.getByRole("heading", { name: "Check your authenticator app", exact: true }).waitFor({ state: "hidden", timeout: 15000 }).then(() => true, () => false);
		if (!finished) { await unexpected("Wise 驗證器代碼核准完成"); return false; }
		text = await page.locator("body").innerText();
	}
	if (/Check your authenticator app/.test(text)) {
		await page.getByRole("button", { name: "Try another way", exact: true }).click();
		await page.getByRole("heading", { name: "Choose a verification method", exact: true }).waitFor({ timeout: 8000 });
		text = await page.locator("body").innerText();
	}
	if (/Choose a verification method/.test(text)) {
		const sms = page.locator("label").filter({ hasText: /^Verify with SMS$/ });
		if ((await sms.count()) !== 1) {
			await unexpected("Verify with SMS");
			return false;
		}
		await sms.click();
		verification.step?.("sms_requested", { expected: "Verify with SMS", observed: "Verify with SMS" });
		await page.getByRole("heading", { name: "We just sent you an SMS", exact: true }).waitFor({ timeout: 12000 });
		text = await page.locator("body").innerText();
	}
	if (/We just sent you an SMS/.test(text)) {
		verification.step?.("sms_reported", { expected: "We just sent you an SMS", observed: "We just sent you an SMS" });
		const code = await verification.ask({ kind: "sms", expiresInMs: 300_000 });
		if (!code || !official(page.url())) return false;
		await page.locator('input[id^="code-"]').fill(code);
		await page.getByRole("button", { name: "Done", exact: true }).click();
		verification.step?.("answer_forwarded", { expected: "Done", observed: "Done" });
		await page
			.getByRole("heading", { name: "We just sent you an SMS", exact: true })
			.waitFor({ state: "hidden", timeout: 15000 })
			.catch(() => {});
		await page.locator("h1:visible").first().waitFor({ timeout: 12000 });
		text = await page.locator("body").innerText();
		if (/We just sent you an SMS/.test(text)) {
			await unexpected("Wise 簡訊驗證完成");
			return false;
		}
	}
	if (/Check your email/.test(text) && /approve this device/.test(text)) {
		verification.step?.("email_reported", { expected: "Check your email、approve this device", observed: "Wise 要求在相同裝置開啟郵件並核准新裝置" });
		if (!(await verification.ask({ kind: "email" })) || !official(page.url())) return false;
		const approved = await page
			.getByRole("heading", { name: "Check your email", exact: true })
			.waitFor({ state: "hidden", timeout: 30000 })
			.then(
				() => true,
				() => false
			);
		if (!approved) await unexpected("Wise 郵件核准後離開新裝置確認頁");
		return approved;
	}
	return undefined;
}

function official(url: string) {
	const parsed = new URL(url);
	return parsed.protocol === "https:" && (parsed.hostname === "wise.com" || parsed.hostname.endsWith(".wise.com"));
}
