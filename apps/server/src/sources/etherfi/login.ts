import { installEtherfiPasskey } from "../browser/passkey.ts";
import type { Page } from "playwright-core";
import type { Verification } from "../../sync/jobs.ts";
import type { BankCredentials } from "../../storage/vault.ts";

export async function loginEtherfi(page: Page, credentials: BankCredentials, verification: Verification) {
	if (!credentials.username || !official(page.url())) return false;
	await page.goto(new URL("/app/cash/sign-in", page.url()).href, { waitUntil: "domcontentloaded", timeout: 20000 });
	const email = page.locator('input[name="email"]');
	const passkey = page.getByRole("button", { name: "Log in with Passkey", exact: true });
	await email.or(passkey).first().waitFor({ timeout: 15000 });
	if (await passkey.isVisible()) return verifyPasskey(page, verification, credentials);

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
	await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
	const submit = page.getByRole("button", { name: /^(Continue|繼續)$/ });
	if ((await input.isVisible()) && (await submit.isEnabled().catch(() => false))) await submit.click();
	verification.step?.("answer_forwarded", { expected: "六碼驗證、自動送出或 Continue／繼續", observed: "已將電子郵件驗證碼送給 ether.fi" });
	const verified = await input.waitFor({ state: "hidden", timeout: 15000 }).then(
		() => true,
		() => false
	);
	if (!verified) return false;
	if (await passkey.isVisible()) return verifyPasskey(page, verification, credentials);
	return true;
}

async function verifyPasskey(page: Page, verification: Verification, credentials: BankCredentials) {
	const title = page.getByRole("heading", { name: "Your account is protected with Passkey", exact: true });
	if (!(await title.isVisible())) return false;
	const remove = credentials.passkey ? await installEtherfiPasskey(page, credentials.passkey) : undefined;
	try {
		await page.getByRole("button", { name: "Log in with Passkey", exact: true }).click({ timeout: 6000 });
		verification.step?.("passkey_requested", { expected: "Your account is protected with Passkey、Log in with Passkey", observed: credentials.passkey ? "已使用憑證庫中的既有 Passkey 回應 ether.fi 驗證" : "已按下 ether.fi 的通行密鑰登入按鈕" });
		if (!remove && !(await verification.ask({ kind: "passkey" }))) return false;
		if (!official(page.url())) return false;
		return await title.waitFor({ state: "hidden", timeout: 20000 }).then(() => true, () => false);
	} finally { await remove?.(); }
}

function official(url: string) {
	const parsed = new URL(url);
	return parsed.protocol === "https:" && (parsed.hostname === "ether.fi" || parsed.hostname.endsWith(".ether.fi"));
}
