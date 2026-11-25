import type { Page } from "playwright-core";
import type { Verification } from "./syncJobs.ts";
import type { BankCredentials } from "./vault.ts";

export async function loginEtherfi(page: Page, credentials: BankCredentials, verification: Verification) {
	if (!credentials.username || !official(page.url())) return false;
	await page.goto(new URL("/app/cash/sign-in", page.url()).href, { waitUntil: "domcontentloaded", timeout: 20000 });
	const email = page.locator('input[name="email"]');
	await email.waitFor({ timeout: 15000 });
	await email.click();
	await email.fill(credentials.username);
	if ((await email.inputValue()) !== credentials.username) return false;
	await page.getByRole("button", { name: /^(Continue|繼續)$/ }).click();
	verification.step?.("login_submitted", { expected: "電子郵件、Continue／繼續", observed: "已送出 ether.fi 電子郵件登入" });
	const input = page.locator('input[name="code"][autocomplete="one-time-code"][maxlength="6"]');
	await input.waitFor({ timeout: 15000 });
	const title = page.getByRole("heading", { name: /^(Check your email|查看你的電子郵件)$/ });
	if ((await title.count()) !== 1) return false;
	verification.step?.("email_code_reported", { expected: "Check your email、六碼驗證欄位", observed: `登入驗證碼已寄送至 ${credentials.username}` });
	const answer = await verification.ask({ kind: "email_code" });
	if (!answer || !official(page.url())) return false;
	await input.fill(answer);
	await page.getByRole("button", { name: /^(Continue|繼續)$/ }).click();
	verification.step?.("answer_forwarded", { expected: "Continue／繼續", observed: "已將電子郵件驗證碼送給 ether.fi" });
	return input.waitFor({ state: "hidden", timeout: 15000 }).then(
		() => true,
		() => false
	);
}

function official(url: string) {
	const parsed = new URL(url);
	return parsed.protocol === "https:" && (parsed.hostname === "ether.fi" || parsed.hostname.endsWith(".ether.fi"));
}
