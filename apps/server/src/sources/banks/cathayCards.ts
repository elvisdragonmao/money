import { createHash } from "node:crypto";
import { z } from "zod";
import type { Page } from "playwright-core";
import type { SyncRange } from "@em-money/core/syncRange";
import { cathayQueryRanges } from "@em-money/core/syncRange";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import type { BankStatement } from "../../sync/statement.ts";
import { trustedBankUrl } from "../browser/login.ts";

const sourceDate = z.string().regex(/^\d{4}-\d{2}-\d{2}T/);
const date = sourceDate.transform(v => v.slice(0, 10));
const day = (value: string) => value.slice(0, 10);
// The bank commonly encodes a date as T00:00:00. This is not evidence of a midnight purchase.
// Only a nonzero local consumption timestamp can supply a time; never borrow the posting timestamp.
function consumptionTime(value: string | null) {
	const match = value?.match(/T((?:[01]\d|2[0-3]):[0-5]\d):([0-5]\d)(?:\.\d+)?(?:\+08:00)?$/);
	return match && (match[1] !== "00:00" || match[2] !== "00") ? match[1] : undefined;
}
const trade = z.object({
	cardNo: z.string(),
	consumeDate: sourceDate.nullable(),
	transDesc: z.string().min(1),
	amount: z.number().finite(),
	beginValueDate: sourceDate.nullable(),
	consumeCountry: z.string().nullable().optional(),
	consumeCurrency: z.string().nullable().optional(),
	consumeAmount: z.number().nullable().optional()
});
const group = z.object({ detailCurrencyType: z.string(), detailType: z.string(), consumeSumAmount: z.number().nullable().optional(), tradeData: z.array(trade).nullable() });
const details = z.object({
	cardInfoList: z.array(z.object({ cardName: z.string(), cardNumber: z.string() })),
	twdBillDetailInfo: z.array(group).nullable(),
	usdBillDetailInfo: z.array(group).nullable(),
	cnyBillDetailInfo: z.array(group).nullable()
});
const billInfo = z.object({ paymentDeadline: date, currencyBillInfoList: z.array(z.object({ currency: z.string(), billDate: date, currentPaymentAmount: z.number(), paymentAmount: z.number() })) });
function content<T>(schema: z.ZodType<T>, value: unknown): T {
	const response = z.object({ success: z.literal(true), returnCode: z.literal("0000"), content: schema }).parse(value);
	return response.content;
}

function cardIdentity(card: string, consumed: string | null, name: string, amount: number) {
	const merchant = name.normalize("NFKC").trim();
	return JSON.stringify([card, consumed?.slice(0, 10) ?? null, /國外交易手續費/.test(merchant) ? "國外交易手續費" : merchant, amount]);
}

export type CathayBillPacket = { month: string; info: unknown; detail: unknown };
export function parseCathayCardBills(packets: CathayBillPacket[]): BankStatement {
	const accounts: BankStatement["accounts"] = [];
	const transactions: BankStatement["transactions"] = [];
	const seen = new Set<string>();
	for (const packet of [...packets].sort((a, b) => a.month.localeCompare(b.month))) {
		const info = content(billInfo, packet.info),
			detail = content(details, packet.detail);
		const billDate = packet.month.slice(0, 10);
		if (!info.currencyBillInfoList.every(b => b.billDate === billDate)) throw new Error("信用卡帳單月份不符");
		for (const b of info.currencyBillInfoList) {
			if (b.currency !== "TWD") throw new Error("尚未驗證的國泰信用卡帳單幣別");
			const key = "cathay-credit-billing:TWD";
			const existing = accounts.find(a => a.key === key);
			// Positive balances mean a credit; card debt is negative in the ledger.
			const account = { key, name: "國泰世華信用卡（臺幣）", type: "信用卡" as const, currency: "TWD" as const };
			if (!existing) accounts.push(account);
		}
		if (detail.usdBillDetailInfo?.length || detail.cnyBillDetailInfo?.length) throw new Error("尚未驗證的外幣信用卡明細");
		const occurrences = new Map<string, number>();
		for (const g of detail.twdBillDetailInfo ?? []) {
			if (g.detailCurrencyType !== "TWD") throw new Error("信用卡明細幣別不符");
			const trades = g.tradeData ?? [];
			if (g.consumeSumAmount != null && Math.round(trades.reduce((s, t) => s + t.amount, 0) * 100) !== Math.round(g.consumeSumAmount * 100)) throw new Error("信用卡分類小計與明細不符");
			for (const t of trades) {
				if (g.detailType === "LastBillAmount") continue;
				if (!t.consumeDate && !t.beginValueDate) {
					if (/上期帳單|上期.*餘額/.test(t.transDesc)) continue;
					throw new Error("信用卡交易缺少日期");
				}
				if (t.amount === 0) continue;
				const payment = /繳款|繳費|扣繳/.test(t.transDesc);
				const identity = cardIdentity(t.cardNo, t.consumeDate, t.transDesc, t.amount);
				const occurrence = (occurrences.get(identity) ?? 0) + 1;
				occurrences.set(identity, occurrence);
				const id =
					"cathay-card-" +
					createHash("sha256")
						.update(identity + ":" + occurrence)
						.digest("hex")
						.slice(0, 40);
				if (seen.has(id)) continue;
				seen.add(id);
				transactions.push({
					account: "cathay-credit-billing:TWD",
					id,
					date: day(t.consumeDate ?? t.beginValueDate!),
					time: consumptionTime(t.consumeDate),
					posted: t.beginValueDate ? day(t.beginValueDate) : undefined,
					memo: t.transDesc,
					amountMinor: -Math.round(t.amount * 100),
					kind: payment ? "transfer" : t.amount < 0 ? "income" : "expense",
					bankFields: {
						摘要: t.transDesc,
						消費日期: t.consumeDate ? day(t.consumeDate) : "未提供",
						原始消費日期欄位: t.consumeDate ?? "未提供",
						原始入帳日期欄位: t.beginValueDate ?? "未提供",
						入帳日期: t.beginValueDate ? day(t.beginValueDate) : "未提供",
						卡號末四碼: t.cardNo.slice(-4),
						帳單結帳日: billDate,
						交易類型: payment ? "信用卡繳款" : t.amount < 0 ? "退款或帳務調整" : "刷卡消費",
						帳單分組: g.detailType,
						...(t.consumeCurrency ? { 消費幣別: t.consumeCurrency } : {}),
						...(t.consumeAmount != null ? { 原幣金額: String(t.consumeAmount) } : {})
					}
				});
			}
		}
	}
	return { accounts, transactions };
}

async function response(page: Page, suffix: string) {
	const res = await page.waitForResponse(r => trustedBankUrl("cathay", r.url()) && new URL(r.url()).pathname.endsWith("/" + suffix) && r.request().method() === "POST", { timeout: 15000 });
	if (!res.ok()) throw new Error("國泰信用卡查詢未成功");
	return res.json();
}
export async function readCathayCards(page: Page, progress?: SyncStepReporter, range: SyncRange = { mode: "month" }): Promise<BankStatement> {
	if (!trustedBankUrl("cathay", page.url())) throw new Error("國泰信用卡來源網址不符");
	await page.getByText("信用卡", { exact: true }).filter({ visible: true }).first().click();
	const firstInfo = response(page, "C_BILL_Q_BillInfo"),
		firstDetail = response(page, "C_BILL_Q_RecentBillDetail");
	await page.getByText("帳單查詢與繳款", { exact: true }).filter({ visible: true }).click();
	const [info, detail] = await Promise.all([firstInfo, firstDetail]);
	const latest = content(billInfo, info);
	const latestMonth = latest.currencyBillInfoList[0]?.billDate;
	if (!latestMonth) throw new Error("未取得信用卡帳單月份");
	const packets: CathayBillPacket[] = [{ month: latestMonth, info, detail }];
	const history = response(page, "C_BILL_Q_HistoryBillList");
	await page.getByText("歷史帳單", { exact: true }).filter({ visible: true }).click();
	const periods = content(z.object({ historyBillInfoList: z.array(z.object({ billDate: date, billStatus: z.string() })) }), await history);
	const modal = page.getByRole("dialog");
	await modal.locator("#bill-history").waitFor({ timeout: 10000 });
	const available = await modal.locator('#bill-history input[type="radio"]').evaluateAll(es => es.map(e => (e as HTMLInputElement).value));
	if (available.length !== periods.historyBillInfoList.length) throw new Error("信用卡歷史月份筆數不符");
	// Query every bank-offered bill; filter the requested dates only after parsing.
	for (const month of available) {
		if (month.slice(0, 10) === latestMonth) continue;
		if (!(await modal.isVisible())) await page.getByText("歷史帳單", { exact: true }).filter({ visible: true }).click();
		await modal.locator("#bill-history").waitFor();
		await modal
			.locator("label")
			.filter({ has: page.locator(`input[value=${JSON.stringify(month)}]`) })
			.click();
		const nextInfo = response(page, "C_BILL_Q_BillInfo"),
			nextDetail = response(page, "C_BILL_Q_RecentBillDetail");
		await modal.getByRole("button", { name: "帳單查詢", exact: true }).click();
		const [info, detail] = await Promise.all([nextInfo, nextDetail]);
		packets.push({ month, info, detail });
		await modal.waitFor({ state: "hidden" });
		progress?.("statement_verified", { expected: month.slice(0, 7) + " 信用卡帳單", observed: "已取得官方帳單與消費明細" });
	}
	if (await modal.isVisible()) await page.keyboard.press("Escape");
	const statement = parseCathayCardBills(packets);
	const ranges = cathayQueryRanges(range),
		start = ranges[0].start,
		end = ranges.at(-1)!.end;
	statement.transactions = statement.transactions.filter(t => (t.date >= start && t.date <= end) || (!!t.posted && t.posted >= start && t.posted <= end));
	const current = await readCurrentCards(page);
	return { accounts: current.accounts, transactions: [...statement.transactions, ...current.transactions] };
}

const currentTrade = z.object({
	consumeDate: sourceDate,
	merchantName: z.string().min(1),
	twdAmount: z.number(),
	foreignCurrency: z.string().optional(),
	foreignAmount: z.number().nullable().optional(),
	cardNo: z.string(),
	mobileCardNo: z.string().optional()
});
export function parseCathayCardCurrent(latestRaw: unknown, quotaRaw: unknown, currentRaw: unknown, unbilledRaw: unknown): BankStatement {
	const latest = content(z.object({ dueDate: date, twdBillDetail: z.object({ currency: z.literal("TWD"), billAmount: z.number() }).nullable(), usdBillDetail: z.unknown().nullable() }), latestRaw);
	if (latest.usdBillDetail) throw new Error("尚未驗證的美元信用卡帳單");
	const quota = content(z.object({ currentAmount: z.number() }), quotaRaw);
	// The live current-consumption tab returns E702 with null content when every
	// authorization has settled. It is an explicit empty snapshot, not a failed query.
	const emptyCurrent = z.object({ success: z.literal(true), returnCode: z.literal("E702"), content: z.null() }).safeParse(currentRaw);
	const current = emptyCurrent.success
		? { currentConsumeDetail: null, queryIsOverLimit: false as const }
		: content(z.object({ currentConsumeDetail: z.array(currentTrade).nullable(), queryIsOverLimit: z.literal(false) }), currentRaw);
	// E702 is the bank's explicit empty result, never a general successful response.
	const unbilled = z
		.object({
			success: z.literal(true),
			returnCode: z.enum(["0000", "E702"]),
			content: z.object({
				unBilledAmount: z.number(),
				unBilledCount: z.number().int().nonnegative(),
				twdUnbilledConsumeDetail: z.array(currentTrade.extend({ currency: z.literal("TWD"), valueDateTime: sourceDate, fee: z.number().nullable().optional() })).nullable(),
				foreignUnbilledConsumeDetail: z.array(z.unknown()).nullable(),
				queryIsOverLimit: z.literal(false)
			})
		})
		.parse(unbilledRaw).content;
	if (unbilled.foreignUnbilledConsumeDetail?.length) throw new Error("尚未驗證的外幣未出帳明細");
	const unbilledRows = unbilled.twdUnbilledConsumeDetail ?? [];
	if (unbilledRows.length !== unbilled.unBilledCount) throw new Error("未出帳筆數不符");
	const unbilledTotal = unbilledRows.reduce((sum, t) => sum + Math.round((t.twdAmount + (t.fee ?? 0)) * 100), 0);
	if (unbilledTotal !== Math.round(unbilled.unBilledAmount * 100)) throw new Error("未出帳總額與明細不符");
	const transactions: BankStatement["transactions"] = [];
	const occurrences = new Map<string, number>();
	for (const t of current.currentConsumeDetail ?? []) {
		if (t.twdAmount <= 0) throw new Error("未驗證的信用卡授權金額");
		const signature = JSON.stringify([t.cardNo, day(t.consumeDate), t.merchantName.trim(), t.twdAmount]);
		const n = (occurrences.get(signature) ?? 0) + 1;
		occurrences.set(signature, n);
		transactions.push({
			account: "cathay-credit-billing:TWD",
			id:
				"cathay-auth-" +
				createHash("sha256")
					.update(signature + ":" + n)
					.digest("hex")
					.slice(0, 40),
			date: day(t.consumeDate),
			time: consumptionTime(t.consumeDate),
			memo: t.merchantName.trim(),
			amountMinor: -Math.round(t.twdAmount * 100),
			kind: "expense",
			status: "waiting",
			reserved: true,
			bankFields: { 摘要: t.merchantName.trim(), 卡號末四碼: t.cardNo.slice(-4), 交易類型: "授權未請款", 消費日期: day(t.consumeDate), 原始消費日期欄位: t.consumeDate }
		});
	}

	const billedOccurrences = new Map<string, number>();
	for (const t of unbilledRows) {
		const entries = [{ name: t.merchantName.trim(), amount: t.twdAmount }, ...(t.fee ? [{ name: "國外交易手續費", amount: t.fee }] : [])];
		for (const entry of entries) {
			if (!entry.amount) continue;
			const signature = cardIdentity(t.cardNo, t.consumeDate, entry.name, entry.amount);
			const n = (billedOccurrences.get(signature) ?? 0) + 1;
			billedOccurrences.set(signature, n);
			transactions.push({
				account: "cathay-credit-billing:TWD",
				id:
					"cathay-card-" +
					createHash("sha256")
						.update(signature + ":" + n)
						.digest("hex")
						.slice(0, 40),
				date: day(t.consumeDate),
				time: consumptionTime(t.consumeDate),
				posted: day(t.valueDateTime),
				memo: entry.name,
				amountMinor: -Math.round(entry.amount * 100),
				kind: entry.amount < 0 ? "income" : "expense",
				bankFields: {
					摘要: entry.name,
					卡號末四碼: t.cardNo.slice(-4),
					交易類型: "已請款未出帳",
					消費日期: day(t.consumeDate),
					入帳日期: day(t.valueDateTime),
					原始消費日期欄位: t.consumeDate,
					原始入帳日期欄位: t.valueDateTime
				}
			});
		}
	}
	const pending = (current.currentConsumeDetail ?? []).reduce((s, t) => s + Math.round(t.twdAmount * 100), 0);
	return {
		accounts: [
			{
				key: "cathay-credit-billing:TWD",
				name: "國泰世華信用卡（臺幣）",
				type: "信用卡",
				currency: "TWD",
				balanceMinor: -Math.round(quota.currentAmount * 100) + pending,
				due: latest.dueDate,
				authorizationsComplete: true
			}
		],
		transactions
	};
}

async function readCurrentCards(page: Page): Promise<BankStatement> {
	await page.getByText("信用卡", { exact: true }).filter({ visible: true }).first().click();
	const latest = response(page, "C_CardInfo_Q_LatestBill"),
		quota = response(page, "C_CardInfo_Q_CardQuota");
	await page.getByText("信用卡帳戶總覽", { exact: true }).filter({ visible: true }).click();
	const [latestRaw, quotaRaw] = await Promise.all([latest, quota]);
	await page.getByText("信用卡", { exact: true }).filter({ visible: true }).first().click();
	const current = response(page, "C_BILL_Q_CardCurrentConsume");
	await page.getByText("刷卡消費明細", { exact: true }).filter({ visible: true }).click();
	const currentRaw = await current;
	const unbilled = response(page, "C_BILL_Q_CardUnbilledConsume");
	await page.getByText("未出帳明細", { exact: true }).filter({ visible: true }).click();
	return parseCathayCardCurrent(latestRaw, quotaRaw, currentRaw, await unbilled);
}
