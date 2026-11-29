import { z } from "zod";
import { currencies } from "@em-money/core/model";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { bankStatement } from "../../sync/statement.ts";

const transaction = z
	.object({
		id: z.string().min(1).max(120),
		date: z.string().min(10).max(80),
		type: z.string().min(1).max(80),
		direction: z.enum(["in", "out"]),
		amount: z.string().regex(/^-?\d+(?:\.\d+)?$/),
		currency: z.string(),
		status: z.enum(["CLEARED", "PENDING", "DECLINED", "VOID"]),
		merchant: z.string().max(1000).optional()
	})
	.passthrough();
const pageSchema = z.object({
	accountLabel: z.string().min(1).max(200),
	transactions: z.array(transaction).max(100),
	returned: z.number().int().min(0).max(100),
	nextPage: z.number().int().min(1).max(200).nullish(),
	incomplete: z.boolean()
});
const knownTypes: Record<string, string> = {
	rain_transaction: "卡片交易",
	topup: "入金",
	completed_withdrawal: "出金",
	swap: "資產兌換",
	affiliate_payout: "推薦回饋",
	due_on_ramp: "入金",
	liquid_deposit: "資產存入",
	on_ramp: "入金",
	physical_card_order: "實體卡費"
};
const transfers = new Set(["topup", "completed_withdrawal", "swap", "due_on_ramp", "liquid_deposit", "on_ramp"]);
const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function etherfiResultPage(result: unknown) {
	const envelope = z
		.object({ isError: z.boolean().optional(), structuredContent: z.unknown().optional(), content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional() })
		.parse(result);
	if (envelope.isError) throw new Error("ether.fi MCP 交易工具回報錯誤");
	if (envelope.structuredContent) return pageSchema.parse(envelope.structuredContent);
	const text = envelope.content?.filter(item => item.type === "text");
	if (text?.length !== 1 || !text[0].text) throw new Error("ether.fi MCP 交易格式與預期不符");
	return pageSchema.parse(JSON.parse(text[0].text));
}
export async function readEtherfiTransactions(call: (args: Record<string, unknown>) => Promise<unknown>, range: SyncRange = { mode: "all" }, progress?: SyncStepReporter, signal?: AbortSignal) {
	const spans = range.mode === "all" ? undefined : cathayQueryRanges(range);
	const from = spans ? `${spans[0].start}T00:00:00+08:00` : "1970-01-01T00:00:00Z";
	const to = spans ? `${spans.at(-1)!.end}T23:59:59.999+08:00` : undefined;
	progress?.("statement_query", { expected: "list_transactions、from／to、nextPage", observed: spans ? `${spans[0].start} ～ ${spans.at(-1)!.end}（臺北時間）` : "全部歷史，不使用預設日期期間" });
	const rows = new Map<string, z.infer<typeof transaction>>();
	let accountLabel = "";
	let page = 1;
	for (;;) {
		if (signal?.aborted) throw new Error("已取消 MCP 查詢");
		const data = etherfiResultPage(await call({ from, ...(to ? { to } : {}), limit: 100, page }));
		if (data.incomplete || data.returned !== data.transactions.length) throw new Error("ether.fi MCP 回傳不完整的交易分頁");
		if (accountLabel && accountLabel !== data.accountLabel) throw new Error("MCP 分頁的帳戶不一致");
		accountLabel = data.accountLabel;
		for (const row of data.transactions) {
			const prior = rows.get(row.id);
			if (prior && JSON.stringify(prior) !== JSON.stringify(row)) throw new Error("MCP 分頁中的交易內容不一致");
			rows.set(row.id, row);
		}
		progress?.("statement_loaded", { expected: "依 nextPage 讀取直到最後一頁", observed: `第 ${page} 頁 ${data.returned} 筆，累計 ${rows.size} 筆${data.nextPage == null ? "，分頁結束" : ""}` });
		if (data.nextPage == null) break;
		if (data.nextPage <= page || page >= 200) throw new Error("MCP 分頁未完成，請縮小查詢期間");
		page = data.nextPage;
	}
	const accounts = new Set<(typeof currencies)[number]>();
	const transactions: ReturnType<typeof bankStatement>["transactions"] = [];
	let pending = 0,
		excluded = 0;
	for (const row of rows.values()) {
		const currency = z.enum(currencies).parse(row.currency.toUpperCase());
		accounts.add(currency);
		if (row.status !== "CLEARED") {
			if (row.status === "PENDING") pending++;
			else excluded++;
			continue;
		}
		if (!knownTypes[row.type]) throw new Error("出現未核對的 ether.fi 交易類型");
		// Negative card amounts are refunds even though the API direction remains out.
		const exactSigned = Number(row.amount) * (row.direction === "out" ? -1 : 1);
		// Round half away from zero (as the statement schema does), so refunds and charges of the same size get the same cents.
		const signed = Math.sign(exactSigned) * Math.round(Math.abs(exactSigned) * 100) || 0;
		if (!Number.isSafeInteger(signed)) throw new Error("ether.fi 金額超出可處理範圍");
		if (exactSigned === 0) continue;
		const rawDate = z.iso.date().parse(row.date.slice(0, 10));
		const zoned = /(?:Z|[+-]\d{2}:\d{2})$/.test(row.date);
		const instant = new Date(zoned ? row.date : row.date + "Z");
		if (!Number.isFinite(instant.getTime())) throw new Error("ether.fi 日期格式不符");
		const date = zoned ? dateFormat.format(instant) : rawDate;
		const time = zoned ? timeFormat.format(instant) : row.date.slice(11, 16);
		const primary = `${exactSigned > 0 && row.type === "rain_transaction" ? "退款 · " : ""}${row.merchant || `ether.fi ${knownTypes[row.type]}`}`;
		const bankFields = Object.fromEntries(
			Object.entries(row)
				.filter(([key]) => key.length <= 40)
				.map(([key, value]) => [key, (typeof value === "string" ? value : JSON.stringify(value)).slice(0, 2000)])
		);
		transactions.push({
			account: currency,
			id: `${row.type}:${row.id}`,
			date,
			time,
			posted: date,
			memo: primary.slice(0, 500),
			amountMinor: signed,
			...(transfers.has(row.type) && String(row.token).toUpperCase() === "USDC" ? { amountExact: exactSigned } : {}),
			kind: transfers.has(row.type) ? "transfer" : exactSigned > 0 ? "income" : "expense",
			bankFields: { ...bankFields, 原始金額: row.amount, 說明: primary.slice(0, 500), 時區: zoned ? "Asia/Taipei" : "來源未提供時區，保留原日期時間" }
		});
	}
	// The Cash account currency is USD even when the selected range has no rows.
	if (!accounts.size) accounts.add("USD");
	const dates = transactions.map(row => row.date).sort();
	progress?.("statement_verified", {
		expected: "分頁完整、交易狀態、筆數",
		observed: `共 ${rows.size} 筆；已入帳 ${transactions.length} 筆，待入帳 ${pending} 筆，拒絕或作廢 ${excluded} 筆。只匯入已入帳交易。`
	});
	progress?.("statement_period", { expected: "實際入帳日期範圍", observed: dates.length ? `${dates[0]} ～ ${dates.at(-1)} · ${transactions.length} 筆` : "所選範圍沒有已入帳交易" });
	return bankStatement({ accounts: [...accounts].map(currency => ({ key: currency, name: `ether.fi Cash ${currency}`, currency, type: "電子支付" })), transactions });
}
