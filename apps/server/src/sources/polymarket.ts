import { createHash } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { z } from "zod";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import { investmentLabels, type InvestmentAction, type InvestmentPosition, type InvestmentSnapshot } from "@em-money/core/investments";
import { bankStatement, type BankOutcome, type BankStatement } from "../sync/statement.ts";

const base = "https://data-api.polymarket.com/v2/";
const numberInput = z.union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i)]);
const numeric = numberInput.transform(Number).pipe(z.number());
const nonnegative = numberInput.transform(Number).pipe(z.number().nonnegative());
const pagination = z.object({ has_more: z.boolean(), next_cursor: z.string().nullish() });
const activitySchema = z.object({
	type: z.string(),
	usdc_size: nonnegative,
	size: nonnegative,
	timestamp: z.number().int().positive(),
	transaction_hash: z.string().min(1),
	token_id: z.string(),
	condition_id: z.string(),
	side: z.string(),
	price: nonnegative,
	title: z.string(),
	outcome: z.string()
});
const tradeSchema = activitySchema.omit({ type: true, usdc_size: true });
const positionSchema = z.object({
	token_id: z.string(),
	condition_id: z.string(),
	current_size: nonnegative,
	avg_price: nonnegative,
	entry_cost_usdc: nonnegative,
	current_price: nonnegative,
	current_value: nonnegative,
	realized_pnl: numeric,
	unrealized_pnl: numeric,
	status: z.string(),
	redeemable: z.boolean(),
	title: z.string(),
	outcome: z.string(),
	last_event_at: z.number().int().nonnegative()
});
const comboPositionSchema = z.object({
	combo_condition_id: z.string(),
	combo_position_id: z.string(),
	outcome_label: z.string(),
	current_size: nonnegative,
	entry_avg_price_usdc: nonnegative,
	gross_entry_cost_usdc: nonnegative,
	realized_payout_usdc: nonnegative,
	status: z.string(),
	redeemable: z.boolean(),
	updated_at: z.string(),
	legs: z.array(z.object({}).passthrough())
});
const comboActivitySchema = z.object({
	id: z.string(),
	type: z.string(),
	timestamp: z.number().int().positive(),
	transaction_hash: z.string(),
	combo_condition_id: z.string(),
	combo_position_id: z.string(),
	amount_usdc: nonnegative.nullish(),
	payout_usdc: nonnegative.nullish()
});
const activityTypes = [
	"TRADE",
	"SPLIT",
	"MERGE",
	"REDEEM",
	"CONVERSION",
	"MIGRATION",
	"REWARD",
	"YIELD",
	"MAKER_REBATE",
	"TAKER_REBATE",
	"REFERRAL_REWARD",
	"DEPOSIT",
	"WITHDRAWAL",
	"DIRECTIONAL_SPLIT",
	"DIRECTIONAL_MERGE",
	"THRESHOLD_COMPOSE",
	"THRESHOLD_DECOMPOSE",
	"TIP"
];
const tokenContracts = [
	{ symbol: "pUSD", address: "0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB" },
	{ symbol: "USDC.e", address: "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174" },
	{ symbol: "USDC", address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359" }
];
const dateTime = new Intl.DateTimeFormat("sv-SE", {
	timeZone: "Asia/Taipei",
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
	hourCycle: "h23"
});
const at = (seconds: number) => dateTime.format(new Date(seconds * 1000));
class SyncError extends Error {}

async function json(url: string | URL, signal?: AbortSignal, body?: unknown): Promise<unknown> {
	for (let attempt = 0; attempt < 3; attempt++) {
		const timeout = AbortSignal.timeout(20000);
		const response = await fetch(url, {
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
			redirect: "error",
			...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {})
		});
		if ((response.status === 429 || response.status === 503) && attempt < 2) {
			const wait = Number(response.headers.get("retry-after") ?? 1);
			if (!Number.isFinite(wait) || wait < 0 || wait > 30) throw new SyncError("Polymarket 資料服務忙碌，請稍後重試");
			await response.body?.cancel();
			await setTimeout(Math.max(1000, wait * 1000), undefined, { signal });
			continue;
		}
		if (!response.ok) throw new SyncError(`Polymarket 資料服務回覆 HTTP ${response.status}`);
		return response.json();
	}
	throw new SyncError("Polymarket 資料服務未完成回應");
}

async function pages<T>(path: string, params: Record<string, string>, schema: z.ZodType<T>, signal?: AbortSignal, progress?: SyncStepReporter) {
	const url = new URL(path, base);
	url.search = new URLSearchParams({ ...params, limit: "1000" }).toString();
	const envelope = z.object({ data: z.array(schema), pagination });
	const result: T[] = [];
	const cursors = new Set<string>();
	for (let page = 0; page < 100; page++) {
		const current = envelope.parse(await json(url, signal));
		result.push(...current.data);
		if (result.length > 25000) throw new SyncError("Polymarket 超過 25,000 筆，請縮小匯入期間");
		progress?.("statement_loaded", { expected: `${path} 的完整游標分頁`, observed: `第 ${page + 1} 頁 ${current.data.length} 筆，累計 ${result.length} 筆` });
		if (!current.pagination.has_more) {
			if (current.pagination.next_cursor) throw new SyncError("Polymarket 分頁完成標記與游標不一致");
			return result;
		}
		const cursor = current.pagination.next_cursor;
		if (!cursor || cursors.has(cursor) || !current.data.length) throw new SyncError("Polymarket 回傳的查詢分頁未完成");
		cursors.add(cursor);
		url.searchParams.set("cursor", cursor);
	}
	throw new SyncError("Polymarket 分頁尚未完成，請縮小期間");
}

export async function readPolygonCash(address: string, signal?: AbortSignal) {
	const configured = process.env.EM_MONEY_POLYGON_RPC_URL;
	const endpoints = configured ? [configured] : ["https://polygon-bor-rpc.publicnode.com", "https://polygon-rpc.com"];
	for (const endpoint of endpoints) {
		try {
			if (new URL(endpoint).protocol !== "https:") throw new SyncError("Polygon RPC 必須使用 HTTPS");
			const rpc = async (method: string, params: unknown[] = []) => {
				const response = z.object({ result: z.string().regex(/^0x[0-9a-f]+$/i) }).parse(await json(endpoint, signal, { jsonrpc: "2.0", id: 1, method, params }));
				return response.result;
			};
			if (BigInt(await rpc("eth_chainId")) !== 137n) throw new SyncError("Polygon RPC 回傳的鏈別不是 Polygon 主網");
			const block = await rpc("eth_blockNumber");
			const cashTokens = [];
			for (const token of tokenContracts) {
				const raw = BigInt(await rpc("eth_call", [{ to: token.address, data: "0x70a08231" + address.slice(2).padStart(64, "0") }, block]));
				if (raw > BigInt(Number.MAX_SAFE_INTEGER)) throw new SyncError("鏈上餘額超過可精確處理的範圍");
				cashTokens.push({ symbol: token.symbol, balance: Number(raw) / 1e6 });
			}
			return { block, cashTokens, cash: cashTokens.reduce((sum, token) => sum + token.balance, 0) };
		} catch (error) {
			if (signal?.aborted) throw error;
		}
	}
	throw new SyncError("無法確認 Polygon 錢包的可用資金；此次不會將未知餘額設為 0");
}

function actionFor(row: z.infer<typeof activitySchema>): { action: InvestmentAction; sign: 1 | -1; kind: "income" | "expense" | "transfer" } {
	const movement = (action: InvestmentAction, sign: 1 | -1) => ({ action, sign, kind: "transfer" as const });
	if (row.type === "TRADE") {
		if (row.side === "BUY") return movement("buy", -1);
		if (row.side === "SELL") return movement("sell", 1);
		throw new SyncError("Polymarket 交易缺少 BUY／SELL 方向");
	}
	if (row.type === "DEPOSIT") return movement("deposit", 1);
	if (row.type === "WITHDRAWAL") return movement("withdrawal", -1);
	if (["SPLIT", "DIRECTIONAL_SPLIT", "THRESHOLD_COMPOSE"].includes(row.type)) return movement("split", -1);
	if (["MERGE", "DIRECTIONAL_MERGE", "THRESHOLD_DECOMPOSE"].includes(row.type)) return movement("merge", 1);
	if (row.type === "REDEEM") return movement("redeem", 1);
	if (row.type === "CONVERSION") return movement("conversion", 1);
	if (row.type === "MIGRATION") return movement("migration", 1);
	if (row.type === "TIP") {
		if (row.side !== "IN" && row.side !== "OUT") throw new SyncError("Polymarket 轉贈缺少 IN／OUT 方向");
		return { action: row.side === "IN" ? "tip_in" : "tip_out", sign: row.side === "IN" ? 1 : -1, kind: row.side === "IN" ? "income" : "expense" };
	}
	if (["YIELD", "REWARD", "MAKER_REBATE", "TAKER_REBATE", "REFERRAL_REWARD"].includes(row.type))
		return { action: row.type === "YIELD" ? "yield" : row.type === "REWARD" ? "reward" : "rebate", sign: 1, kind: "income" };
	throw new SyncError(`尚未辨識的 Polymarket 活動：${row.type.slice(0, 40)}`);
}

export async function readPolymarket(address: string | undefined, signal?: AbortSignal, progress?: SyncStepReporter, range: SyncRange = { mode: "all" }): Promise<BankOutcome> {
	if (!address || !/^0x[0-9a-f]{40}$/i.test(address)) return { status: "error", detail: "尚未設定有效的 Polymarket 公開錢包地址", requiresAuthorization: true };
	address = address.toLowerCase();
	try {
		const spans = range.mode === "all" ? undefined : cathayQueryRanges(range);
		const start = spans ? Math.floor(Date.parse(spans[0].start + "T00:00:00+08:00") / 1000) : 1;
		const end = Math.min(Math.floor(Date.now() / 1000), spans ? Math.floor(Date.parse(spans.at(-1)!.end + "T23:59:59+08:00") / 1000) : Infinity);
		progress?.("statement_query", { expected: "全部活動類型、入出金、轉贈、完整游標分頁", observed: `${spans?.[0].start ?? "全部歷史"} ～ ${at(end).slice(0, 10)}；持倉與可用資金另查目前快照` });
		const activity = await pages(
			"activity",
			{ user: address, start: String(start), end: String(end), type: activityTypes.join(","), exclude_deposits_withdrawals: "false", sort_direction: "ASC" },
			activitySchema,
			signal,
			progress
		);
		if (activity.some(row => row.timestamp < start || row.timestamp > end)) throw new SyncError("Polymarket 活動日期超出要求期間");
		const trades = await pages(
			"trades",
			{ user: address, start: String(start), end: String(end), taker_only: "false", filter_type: "TOKENS", filter_amount: "0.000000001" },
			tradeSchema,
			signal,
			progress
		);
		const tradeKey = (row: z.infer<typeof tradeSchema>) => JSON.stringify([row.transaction_hash, row.token_id, row.side, row.timestamp, Number(row.size.toFixed(9))]);
		const countTrades = (rows: z.infer<typeof tradeSchema>[]) => {
			const counts = new Map<string, number>();
			for (const row of rows) {
				const key = tradeKey(row);
				counts.set(key, (counts.get(key) ?? 0) + 1);
			}
			return counts;
		};
		const activityTrades = countTrades(activity.filter(row => row.type === "TRADE" && row.size >= 1e-9));
		const nativeTrades = countTrades(trades);
		if (activityTrades.size !== nativeTrades.size || [...nativeTrades].some(([key, count]) => activityTrades.get(key) !== count))
			throw new SyncError("Polymarket 活動與逐筆成交不一致，未將缺漏紀錄標為完成");
		progress?.("statement_verified", { expected: "全部 maker／taker 成交與活動明細逐筆對應", observed: `${trades.length} 筆成交，交易識別、方向、數量與時間均相符` });
		const comboEvents = await pages("activity/combos", { user: address }, comboActivitySchema, signal, progress);
		progress?.("portfolio_read", { expected: "目前持倉、已平倉、組合部位與持倉總值" });
		const open = await pages("positions", { user: address, status: "OPEN", include_archived: "true", filter_amount: "0" }, positionSchema, signal, progress);
		const closed = await pages("positions", { user: address, status: "CLOSED" }, positionSchema, signal, progress);
		const combos = await pages("positions/combos", { user: address, updated_after: "1" }, comboPositionSchema, signal, progress);
		const valueUrl = new URL("value", base);
		valueUrl.searchParams.set("user", address);
		const statsUrl = new URL("user-stats", base);
		statsUrl.searchParams.set("user", address);
		const value = z.object({ data: z.object({ proxy_wallet: z.string(), value: nonnegative }) }).parse(await json(valueUrl, signal)).data;
		const pnl = z
			.object({ data: z.object({ all_time_pnl: z.object({ timestamp: z.number(), realized_pnl: numeric, yield_income: numeric }).nullish() }).nullable() })
			.parse(await json(statsUrl, signal)).data?.all_time_pnl;
		if (value.proxy_wallet.toLowerCase() !== address) throw new SyncError("Polymarket 回傳的持倉錢包與要求不符");
		const cash = await readPolygonCash(address, signal);
		progress?.("cash_verified", { expected: "Polygon 主網、同一區塊的 pUSD／USDC.e／USDC 餘額", observed: `可用資金 ${cash.cash.toFixed(6)} · 區塊 ${BigInt(cash.block)}` });
		const positions: InvestmentPosition[] = [...open, ...closed].map(row => ({
			id: row.token_id,
			title: row.title || "未命名市場",
			outcome: row.outcome,
			quantity: row.current_size,
			price: row.current_price,
			value: row.current_value,
			cost: row.entry_cost_usdc,
			realizedPnl: row.realized_pnl,
			unrealizedPnl: row.unrealized_pnl,
			status: row.status,
			redeemable: row.redeemable,
			valuation: "market",
			conditionId: row.condition_id,
			...(row.last_event_at ? { updatedAt: new Date(row.last_event_at * 1000).toISOString() } : {})
		}));
		for (const row of combos)
			positions.push({
				id: row.combo_position_id,
				title: "組合部位",
				outcome: row.outcome_label,
				quantity: row.current_size,
				price: row.entry_avg_price_usdc,
				value: row.current_size * row.entry_avg_price_usdc,
				cost: row.gross_entry_cost_usdc,
				realizedPnl: row.realized_payout_usdc - row.gross_entry_cost_usdc,
				unrealizedPnl: 0,
				status: row.status,
				redeemable: row.redeemable,
				valuation: "cost",
				conditionId: row.combo_condition_id,
				updatedAt: row.updated_at
			});
		const occurrences = new Map<string, number>();
		const fundingOccurrences = new Map<string, number>();
		const transactions: BankStatement["transactions"] = activity.map(row => {
			const { action, sign, kind } = actionFor(row);
			const exact = row.usdc_size === 0 ? 0 : row.usdc_size * sign;
			const identity = createHash("sha256")
				.update(JSON.stringify([row.transaction_hash, row.type, row.token_id, row.condition_id, row.side, row.timestamp, row.size, row.usdc_size, row.price]))
				.digest("hex");
			const occurrence = (occurrences.get(identity) ?? 0) + 1;
			occurrences.set(identity, occurrence);
			const fundingId = `${row.transaction_hash}:${row.type}`;
			const fundingOccurrence = (fundingOccurrences.get(fundingId) ?? 0) + 1;
			fundingOccurrences.set(fundingId, fundingOccurrence);
			const id = ["DEPOSIT", "WITHDRAWAL"].includes(row.type) ? `${fundingId}${fundingOccurrence > 1 ? ":" + fundingOccurrence : ""}` : `${identity}:${occurrence}`;
			const name = ["Polymarket " + investmentLabels[action], row.title, row.outcome].filter(Boolean).join(" · ").slice(0, 500);
			return {
				account: address!,
				id,
				date: at(row.timestamp).slice(0, 10),
				time: at(row.timestamp).slice(11, 16),
				posted: at(row.timestamp).slice(0, 10),
				memo: name,
				kind: exact === 0 ? "transfer" : kind,
				investmentAction: action,
				amountMinor: Math.sign(exact) * Math.round(Math.abs(exact) * 100),
				amountExact: exact,
				bankFields: {
					說明: name,
					活動類型: row.type,
					交易方向: row.side || investmentLabels[action],
					原始金額: String(exact),
					原始數量: String(row.size),
					成交單價: String(row.price),
					市場: row.title || "—",
					結果: row.outcome || "—",
					市場ID: row.condition_id || "—",
					部位ID: row.token_id || "—",
					鏈上交易: row.transaction_hash,
					原始時間: new Date(row.timestamp * 1000).toISOString(),
					...(exact === 0 ? { 非現金活動: "true" } : {})
				}
			};
		});
		for (const row of comboEvents.filter(row => row.timestamp >= start && row.timestamp <= end)) {
			// Main feed owns the cash leg when both endpoints describe one action.
			const mirrored = activity.some(main => main.transaction_hash === row.transaction_hash && main.type === row.type);
			if (mirrored) continue;
			const type = row.type === "REDEEM" ? "redeem" : row.type === "SPLIT" ? "split" : row.type === "MERGE" ? "merge" : "conversion";
			const amount = row.type === "REDEEM" ? (row.payout_usdc ?? row.amount_usdc ?? 0) : row.type === "SPLIT" ? -(row.amount_usdc ?? 0) : row.type === "MERGE" ? (row.amount_usdc ?? 0) : 0;
			transactions.push({
				account: address,
				id: `combo:${row.id}`,
				date: at(row.timestamp).slice(0, 10),
				time: at(row.timestamp).slice(11, 16),
				memo: `Polymarket 組合${investmentLabels[type]}`,
				kind: "transfer",
				investmentAction: type,
				amountMinor: Math.sign(amount) * Math.round(Math.abs(amount) * 100),
				amountExact: amount,
				bankFields: {
					說明: `Polymarket 組合${investmentLabels[type]}`,
					活動類型: row.type,
					原始金額: String(amount),
					市場ID: row.combo_condition_id,
					部位ID: row.combo_position_id,
					鏈上交易: row.transaction_hash,
					非現金活動: amount === 0 ? "true" : "false"
				}
			});
		}
		const dates = transactions.map(row => row.date).sort();
		const held = positions.filter(position => position.status !== "CLOSED" && !position.status.startsWith("RESOLVED"));
		const holdingsValue = Math.round(held.reduce((sum, position) => sum + position.value, 0) * 1e6) / 1e6;
		if (!held.length && value.value > 0) throw new SyncError("Polymarket 官方市值非零但部位清單為空，未將缺漏估值寫成 0");
		const investment: InvestmentSnapshot = {
			at: new Date().toISOString(),
			...cash,
			holdingsValue,
			reportedHoldingsValue: value.value,
			unrealizedPnl: open.reduce((sum, row) => sum + row.unrealized_pnl, 0),
			...(pnl ? { realizedPnl: pnl.realized_pnl, yieldIncome: pnl.yield_income, pnlAt: new Date(pnl.timestamp * 1000).toISOString() } : {}),
			positions,
			activityCount: transactions.length,
			...(dates.length ? { historyStart: dates[0], historyEnd: dates.at(-1) } : {})
		};
		progress?.("portfolio_verified", {
			expected: "持倉、已平倉、可用資金分開核對，避免重複加總",
			observed: `持倉 ${open.length} 筆、已平倉 ${closed.length} 筆、組合 ${combos.length} 筆；本次部位加總 ${holdingsValue.toFixed(4)}，官方彙總 ${value.value.toFixed(4)}，可用 ${cash.cash.toFixed(6)}`
		});
		progress?.("statement_verified", { expected: "完整所選期間活動、原始精度與筆數", observed: `${transactions.length} 筆 · ${dates[0] ?? "無交易"} ～ ${dates.at(-1) ?? "無交易"}` });
		return {
			statement: bankStatement({
				accounts: [
					{
						key: address,
						name: "Polymarket 資金",
						currency: "USDC",
						type: "投資",
						balanceMinor: Math.round((cash.cash + holdingsValue) * 100),
						balanceExact: Math.round((cash.cash + holdingsValue) * 1e6) / 1e6,
						investment
					}
				],
				transactions
			})
		};
	} catch (error) {
		const detail =
			error instanceof SyncError
				? error.message
				: error instanceof z.ZodError
					? "Polymarket 回傳的欄位格式與預期不符，未匯入不完整資料"
					: signal?.aborted
						? "已取消 Polymarket 同步"
						: "Polymarket 完整資料讀取失敗，請查看同步步驟";
		progress?.("screen_unexpected", { expected: "完整 Polymarket API 活動、持倉與鏈上可用資金", observed: detail });
		return { status: "error", detail };
	}
}
