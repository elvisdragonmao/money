import { createHash } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import type { Page, Response } from "playwright-core";
import { z } from "zod";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import { trustedBankUrl, unexpectedBankScreen } from "../browser/login.ts";
import { bankStatement, type BankOutcome, type BankStatement } from "../../sync/statement.ts";
import { parseDepositTable } from "../browser/depositTables.ts";

const rowSchema = z.object({ pk: z.union([z.number().int(), z.string().min(1)]), date: z.string().regex(/^\d{8}$/), amount: z.number(), tranDesc: z.string(), name: z.string(), comment: z.string() });
const listSchema = z.object({ stat: z.literal("ok"), result: z.object({ transLogList: z.array(rowSchema) }) });
const detailSchema = z.object({
	stat: z.literal("ok"),
	result: z.object({ pk: z.union([z.number().int(), z.string().min(1)]), accountNumber: z.string().nullable(), amount: z.number(), balance: z.number(), title: z.string() })
});
const endpoint = "/TSDIB_RWB_restful/HistoryService/getTransaction";
const rowsOnPage = (page: Page) => page.locator('.table-row[data-toggle="modal"]:visible').filter({ has: page.locator(".table-column.date") });

export async function readTaishinStatement(page: Page, progress?: SyncStepReporter, range: SyncRange = { mode: "all" }): Promise<BankOutcome> {
	const fail = async (expected: string, detail: string): Promise<BankOutcome> => {
		await unexpectedBankScreen(page, progress, expected);
		return { status: "error", detail };
	};
	if (!trustedBankUrl("taishin", page.url()) || new URL(page.url()).pathname !== "/WebBank/dashboard") return fail("Richart 首頁", "尚未進入 Richart 帳務首頁");
	const records = new Map<string, z.infer<typeof rowSchema>>();
	let received = 0;
	let invalid = false;
	const capture = async (response: Response) => {
		if (!trustedBankUrl("taishin", response.url()) || ![endpoint, "/TSDIB_RWB_restful/HistoryService/getNewTransaction"].includes(new URL(response.url()).pathname)) return;
		const result = listSchema.safeParse(await response.json().catch(() => undefined));
		if (!response.ok() || !result.success) {
			invalid = true;
			return;
		}
		for (const row of result.data.result.transLogList) records.set(String(row.pk), row);
		received++;
	};
	page.on("response", capture);
	try {
		await page.getByText("帳戶設定", { exact: true }).filter({ visible: true }).click({ timeout: 6000 });
		await page.waitForURL(url => url.pathname !== "/WebBank/dashboard", { timeout: 8000 });
		await page.getByText("首頁", { exact: true }).filter({ visible: true }).click({ timeout: 6000 });
		const title = page.getByText("臺幣活存帳戶", { exact: true });
		await title.waitFor({ timeout: 12000 });
		const notice = page.getByText("我知道了", { exact: true }).filter({ visible: true });
		if ((await notice.count()) === 1) {
			await notice.click({ timeout: 5000 });
			progress?.("notice_dismissed", { expected: "我知道了", observed: "我知道了" });
		}
		await page.getByText("近期帳戶明細", { exact: true }).waitFor({ timeout: 8000 });
		const accountText = await page
			.getByText(/^我的帳號\s*\(812\)/)
			.filter({ visible: true })
			.innerText();
		const number = accountText.match(/\(812\)\s*([\d-]+)/)?.[1].replaceAll("-", "");
		if (!number) return fail("臺幣活存帳號", "Richart 未提供可辨識的活存帳號");
		const balanceText = await page
			.getByText("帳戶餘額", { exact: true })
			.first()
			.evaluate(el => el.parentElement?.nextElementSibling?.textContent?.trim() ?? "");
		const balance = Number(balanceText.replace(/[$,\s]/g, ""));
		if (!/^\$[\d,]+(?:\.\d{1,2})?$/.test(balanceText.replace(/\s/g, "")) || !Number.isFinite(balance)) return fail("帳戶餘額", "Richart 的帳戶餘額無法辨識");
		for (let attempt = 0; attempt < 100 && !received && !invalid; attempt++) await setTimeout(100);
		await page.waitForLoadState("networkidle", { timeout: 7000 }).catch(() => {});
		await setTimeout(900);
		if (!received || invalid) return fail("近期帳戶明細回應成功", "Richart 未回傳有效的近期帳戶明細");
		progress?.("statement_read", { expected: "臺幣活存帳戶、帳戶餘額、近期帳戶明細", observed: `已核對臺幣帳戶與餘額，目前讀取 ${records.size} 筆` });
		const selected = range.mode === "all" ? undefined : cathayQueryRanges(range);
		const start = selected?.[0].start;
		const end = selected?.at(-1)?.end;
		for (let pageNumber = 0; pageNumber < 180; pageNumber++) {
			const oldest = await rowsOnPage(page)
				.last()
				.locator(".date")
				.textContent()
				.then(text => text?.trim().replaceAll("/", ""))
				.catch(() => undefined);
			if (start && oldest && oldest < start.replaceAll("-", "")) break;
			const more = page.getByRole("button", { name: "看更多", exact: true });
			if (!(await more.isVisible())) break;
			if (pageNumber === 179) return fail("完整明細載入結束", "Richart 明細超過這次可核對的分段數");
			const previous = received;
			const [response] = await Promise.all([
				page.waitForResponse(res => trustedBankUrl("taishin", res.url()) && new URL(res.url()).pathname === endpoint, { timeout: 12000 }).catch(() => undefined),
				more.click({ timeout: 6000 })
			]);
			if (!response) {
				if (!(await more.isVisible()) && (await rowsOnPage(page).count()) === records.size) break;
				return fail("看更多回應成功", "Richart 未成功回應較早明細查詢");
			}
			if (!response.ok()) return fail("看更多回應成功", "Richart 未成功回應較早明細查詢");
			for (let attempt = 0; attempt < 80 && received === previous && !invalid; attempt++) await setTimeout(100);
			await page.waitForLoadState("networkidle", { timeout: 7000 }).catch(() => {});
			await setTimeout(900);
			if (invalid || received === previous) return fail("較早交易明細清單", "Richart 的較早明細格式與預期不符");
			progress?.("statement_loaded", { expected: "看更多", observed: `畫面已展開 ${await rowsOnPage(page).count()} 筆交易` });
		}
		for (let attempt = 0; attempt < 80 && !start && (await rowsOnPage(page).count()) !== records.size; attempt++) await setTimeout(100);
		if (!start && (await rowsOnPage(page).count()) !== records.size) return fail("畫面筆數與已讀明細一致", "Richart 顯示筆數與銀行回應不符");
		const visible = await rowsOnPage(page).evaluateAll(els =>
			els.map(el => ({
				date: el.querySelector(".date")?.textContent?.trim().replaceAll("/", ""),
				title: el.querySelector(".name")?.textContent?.trim(),
				description: el.querySelector(".desc")?.textContent?.trim(),
				amount: Number(el.querySelector(".money")?.textContent?.replace(/[$,\s]/g, ""))
			}))
		);
		const sources = [...records.values()].toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, visible.length);
		if (
			visible.some(
				(row, index) => row.date !== sources[index]?.date || row.title !== sources[index]?.tranDesc.trim() || row.description !== sources[index]?.name.trim() || row.amount !== sources[index]?.amount
			)
		)
			return fail("畫面交易與銀行回應一致", "Richart 頁面明細與銀行回應不符");
		const key = createHash("sha256")
			.update("taishin-twd:" + number.replace(/^0+/, ""))
			.digest("hex");
		const transactions: BankStatement["transactions"] = [];
		for (const [index, source] of sources.entries()) {
			const date = source.date.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
			if ((start && date < start) || (end && date > end)) continue;
			const [response] = await Promise.all([
				page.waitForResponse(res => trustedBankUrl("taishin", res.url()) && new URL(res.url()).pathname === endpoint + "Detail", { timeout: 12000 }).catch(() => undefined),
				rowsOnPage(page).nth(index).click({ timeout: 6000 })
			]);
			const detail = detailSchema.safeParse(await response?.json().catch(() => undefined));
			if (!response?.ok() || !detail.success) return fail("明細內容回應成功", "Richart 未回傳有效的單筆明細");
			const item = detail.data.result;
			if (String(item.pk) !== String(source.pk) || Math.abs(item.amount) !== Math.abs(source.amount)) return fail("所選交易的識別碼與金額", "Richart 單筆明細與交易清單不符");
			const modal = page.locator(".modal-account-details:visible");
			await modal.getByText("明細內容", { exact: true }).waitFor({ timeout: 7000 });
			const fields = await modal
				.locator(".table-row")
				.evaluateAll(els =>
					Object.fromEntries(
						els
							.map(el => [el.querySelector(".name")?.textContent?.trim() ?? "", el.querySelector(".desc")?.textContent?.trim() ?? ""])
							.filter(([label, value]) => label && value && !/^[-—–\s]+$/.test(value))
					)
				);
			fields["交易金額"] = (await modal.locator(".amount").innerText()).trim();
			const required = ["交易金額", "摘要", "帳務日期", "交易日期", "帳戶餘額"];
			if (required.some(label => !fields[label])) return fail(required.join("、"), "Richart 單筆明細缺少必要欄位");
			if (Math.abs(Number(fields["交易金額"].replace(/[$,\s]/g, ""))) !== Math.abs(item.amount) || fields["摘要"] !== item.title.trim())
				return fail("明細金額與摘要", "Richart 明細內容與銀行回應不符");
			const parsed = parseDepositTable({
				headings: ["交易日期", "帳務日期", "說明", "金額"],
				rows: [[fields["交易日期"], fields["帳務日期"], fields["摘要"], (source.amount > 0 ? "+" : "") + source.amount]]
			})?.[0];
			if (!parsed || parsed.posted !== date || parsed.amountMinor !== Math.round(source.amount * 100)) return fail("交易日期、帳務日期、金額", "Richart 明細日期或金額與畫面不符");
			transactions.push({ ...parsed, id: String(item.pk), account: key, bankFields: fields });
			progress?.("transaction_verified", { expected: `第 ${index + 1} 筆交易 · ${date}`, observed: Object.keys(fields).join("、") });
			await modal.locator("button.btn-close").click({ timeout: 5000 });
			await modal.waitFor({ state: "hidden", timeout: 5000 });
		}
		progress?.("statement_verified", { expected: `${sources.length} 筆已載入交易`, observed: `已核對清單與逐筆明細，本次範圍共 ${transactions.length} 筆` });
		return {
			statement: bankStatement({ accounts: [{ key, number: number.replace(/^0+/, ""), name: "台新 Richart 臺幣帳戶", currency: "TWD", balanceMinor: Math.round(balance * 100) }], transactions })
		};
	} finally {
		page.off("response", capture);
	}
}
