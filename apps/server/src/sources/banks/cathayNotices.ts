import type { Page } from "playwright-core";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { trustedBankUrl, unexpectedBankScreen } from "../browser/login.ts";

export function isCathayInformationalNotice(title: string, text: string) {
	return (
		/公告|維護|提醒|通知|重要訊息/.test(title) &&
		!/密碼.{0,8}(?:錯誤|有誤|不正確)|帳(?:號|戶).{0,12}(?:鎖定|停用)|登入失敗|驗證.{0,8}(?:失敗|錯誤)|剩餘.{0,6}次|登入.{0,8}次數|access denied/i.test(text)
	);
}

export async function prepareCathayNotices(page: Page, progress?: SyncStepReporter) {
	// These are Cathay's login announcement containers, not the general error,
	// OTP, device-trust, transaction or terms-confirmation dialogs.
	const notices = page.locator("#divSystemLoginMsgList:visible, #systemMaintainModal:visible");
	const dismiss = async () => {
		for (let count = 0; count < 10; count++) {
			if (!(await notices.count())) return;
			if (!trustedBankUrl("cathay", page.url()) || (await notices.count()) !== 1) throw new Error("國泰公告來源或數量與預期不符");
			const notice = notices.first();
			const text = (await notice.innerText()).trim();
			const title =
				text
					.split(/\r?\n/)
					.find(line => line.trim())
					?.trim() ?? "";
			const confirm = notice.getByRole("button", { name: "我知道了", exact: true }).filter({ visible: true });
			if (!isCathayInformationalNotice(title, text) || (await confirm.count()) !== 1) {
				await unexpectedBankScreen(page, progress, "國泰一般公告、我知道了");
				throw new Error("國泰提示不是可自動確認的一般公告");
			}
			await confirm.click({ timeout: 6000 });
			await page.waitForFunction(
				previous => {
					const visible = [...document.querySelectorAll<HTMLElement>("#divSystemLoginMsgList, #systemMaintainModal")].filter(
						el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden"
					);
					return !visible.length || visible[0].innerText.trim() !== previous;
				},
				text,
				{ timeout: 6000 }
			);
			progress?.("notice_dismissed", { expected: "一般公告、我知道了，確認後接續登入", observed: text.replace(/\s+/g, " ").slice(0, 300) });
		}
		if (await notices.count()) throw new Error("國泰公告超過可處理的數量");
	};
	// Announcements load asynchronously and can appear after fields are visible.
	// The handler also catches a notice that appears between fill/click actions.
	await dismiss();
	await page.addLocatorHandler(
		notices,
		async () => {
			try {
				await dismiss();
			} catch {
				// Never reject Playwright's asynchronous event callback: leave the
				// blocker visible so the original action fails through the bank reader.
				await page.removeLocatorHandler(notices).catch(() => {});
				await unexpectedBankScreen(page, progress, "可確認的一般公告；登入錯誤保留在畫面上").catch(() => {});
			}
		},
		{ noWaitAfter: true }
	);
}
