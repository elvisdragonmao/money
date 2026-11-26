import type { Page } from "playwright-core";
import { z } from "zod";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { trustedBankUrl, unexpectedBankScreen } from "../browser/login.ts";
import { bankStatement, type BankOutcome } from "../../sync/statement.ts";
import { parseDepositTable, readDepositTables } from "../browser/depositTables.ts";

const responseSchema = z.object({
	code: z.literal("200"),
	content: z.object({
		acctNbr: z.string().regex(/^\d+$/),
		acctNick: z.string(),
		acctBal: z.number(),
		totTxCnt: z.number().int().nonnegative(),
		txCnt: z.number().int().nonnegative(),
		txLst: z.array(
			z.object({
				txSeqNbr: z.union([z.string(), z.number()]),
				txDt: z.string().regex(/^\d{8}$/),
				txAmt: z.number(),
				bizTxFuncTpNm: z.string(),
				txRmkCont: z.string().nullable(),
				txMemoVal: z.string().nullable()
			})
		)
	})
});

export async function readLineStatement(page: Page, progress?: SyncStepReporter, range: SyncRange = { mode: "all" }): Promise<BankOutcome> {
	const fail = async (expected: string, detail: string): Promise<BankOutcome> => {
		await unexpectedBankScreen(page, progress, expected);
		return { status: "error", detail };
	};
	if (!trustedBankUrl("line", page.url())) return { status: "error", detail: "網銀導向未驗證的網址" };
	const title = page.getByText("帳戶交易明細查詢", { exact: true }).and(page.locator("h1"));
	await title.waitFor({ timeout: 10000 });
	const account = page.locator("#account-dropdown");
	await account.locator('option[value]:not([value=""]):not([disabled])').first().waitFor({ state: "attached", timeout: 10000 });
	const choices = await account
		.locator('option[value]:not([value=""]):not([disabled])')
		.evaluateAll(els => els.map(el => ({ value: (el as HTMLOptionElement).value, label: el.textContent?.trim() ?? "" })));
	if (choices.length !== 1) return fail("一個已對應的查詢帳戶", "LINE Bank 的帳戶清單需要重新對應");
	await account.selectOption(choices[0].value);
	progress?.("statement_query", { expected: "請選擇查詢帳戶、查詢帳戶交易明細", observed: "已選擇帳戶並查詢最近 30 天" });
	const [response] = await Promise.all([
		page
			.waitForResponse(res => trustedBankUrl("line", res.url()) && new URL(res.url()).pathname === "/v1/account/history/transactions" && res.request().method() === "POST", { timeout: 12000 })
			.catch(() => undefined),
		page.getByRole("button", { name: "查詢帳戶交易明細", exact: true }).click({ timeout: 6000 })
	]);
	if (!response?.ok()) return fail("LINE Bank 交易明細查詢成功", "LINE Bank 未成功回應交易明細查詢");
	const parsed = responseSchema.safeParse(await response.json().catch(() => undefined));
	if (!parsed.success) return fail("LINE Bank 帳戶、餘額與交易清單", "LINE Bank 明細回應格式與預期不符");
	const data = parsed.data.content;
	if (data.acctNbr !== choices[0].label.replace(/\D/g, "")) return fail("查詢結果的帳號與選擇帳號相符", "LINE Bank 回應的帳戶與選擇不符");
	if (data.totTxCnt !== data.txLst.length || data.txCnt !== data.txLst.length) return fail("完整的最近 30 天交易清單", "LINE Bank 尚有後續資料，這次查詢尚未完整讀取");
	await page
		.getByText(/最近\s*30\s*天交易紀錄/)
		.filter({ visible: true })
		.first()
		.waitFor({ timeout: 7000 });
	const oldest = new Date(cathayQueryRanges({ mode: "month" })[0].end + "T00:00:00Z");
	oldest.setUTCDate(oldest.getUTCDate() - 29);
	const selected = range.mode === "all" ? undefined : cathayQueryRanges(range);
	const availableStart = oldest.toISOString().slice(0, 10);
	const requestedStart = selected?.[0].start ?? availableStart;
	const start = range.mode === "custom" ? requestedStart : [requestedStart, availableStart].sort().at(-1)!;
	const end = selected?.at(-1)?.end ?? cathayQueryRanges({ mode: "month" })[0].end;
	if (start < availableStart) return fail("最近 30 天的交易紀錄", "LINE Bank 友善網銀僅提供最近 30 天，較早紀錄請手動匯入");
	if (!data.txLst.length)
		return {
			statement: bankStatement({
				accounts: [
					{ key: "default-twd", number: /^\d{8,20}$/.test(choices[0].value) ? choices[0].value : undefined, name: data.acctNick, currency: "TWD", balanceMinor: Math.round(data.acctBal * 100) }
				],
				transactions: []
			})
		};
	const table = page.locator("table:visible");
	await table.first().waitFor({ timeout: 7000 });
	const grids = await readDepositTables(table);
	const grid = grids.find(grid => ["時間", "摘要", "金額"].every(label => grid.headings.includes(label)));
	if (!grid) return fail("時間、摘要、金額", "LINE Bank 明細欄位與預期不符");
	progress?.("statement_columns", { expected: "時間、摘要、金額", observed: grid.headings.join("、") });
	const rows = parseDepositTable(grid);
	if (!rows || rows.length !== data.totTxCnt) return fail("頁面筆數與銀行回應相符", "LINE Bank 頁面明細筆數與回應不符");
	const transactions = rows.flatMap((row, index) => {
		const source = data.txLst[index];
		const date = source.txDt.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
		if (row.date !== date || Math.abs(row.amountMinor) !== Math.round(Math.abs(source.txAmt) * 100)) throw new Error("LINE Bank 頁面交易與回應不符");
		if (date < start || date > end) return [];
		const bankFields = Object.fromEntries(
			Object.entries({
				摘要: source.bizTxFuncTpNm,
				交易資訊: source.txRmkCont || row.memo,
				備註: source.txMemoVal,
				交易序號: String(source.txSeqNbr)
			}).filter(([, value]) => value)
		) as Record<string, string>;
		// Keep the memo-based identity used by already imported LINE transactions.
		return [{ ...row, account: "default-twd", posted: date, bankFields }];
	});
	progress?.("statement_verified", { expected: `${data.totTxCnt} 筆最近 30 天交易`, observed: `已核對 ${rows.length} 筆，匯入期間 ${start} ～ ${end}` });
	return {
		statement: bankStatement({
			accounts: [
				{ key: "default-twd", number: /^\d{8,20}$/.test(choices[0].value) ? choices[0].value : undefined, name: data.acctNick, currency: "TWD", balanceMinor: Math.round(data.acctBal * 100) }
			],
			transactions
		})
	};
}
