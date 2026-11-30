import { categoryListSchema, categoryNameSchema } from "./categories.ts";
import { cashSnapshotSchema } from "./cash.ts";
import { z } from "zod";
import { investmentActionSchema, investmentSnapshotSchema } from "./investments.ts";
import { aiProviderSchema } from "./ai.ts";
import { syncTraceSchema } from "./syncJob.ts";

export const mcpPermissionSchema = z.enum(["read", "record", "review", "sync"]);

export const meals = ["早餐", "午餐", "晚餐", "宵夜", "點心"] as const;
export const currencies = ["TWD", "USD", "USDC", "EUR", "JPY"] as const;
export const statusLabels = { pending: "待核對", waiting: "等待入帳", done: "已核對" };
export const kindLabels = {
	expense: "支出",
	income: "收入",
	transfer: "本人互轉",
	advance: "代墊",
	repayment: "代墊回收",
	settlement: "信用卡繳款",
	split: "互相代付"
};
export const reviewLabels = {
	category: "分類建議",
	transfer: "轉帳配對",
	advance: "代墊辨識",
	meal: "餐費缺漏",
	match: "暫存配對",
	invoice: "發票配對"
};
export const DEMO_DAY = "2026-11-24";
export const accountSchema = z.object({
	id: z.string(),
	name: z.string().trim().min(1),
	number: z
		.string()
		.regex(/^\d{8,20}$/)
		.optional(),
	type: z.enum(["銀行帳戶", "信用卡", "電子支付", "現金", "投資"]),
	currency: z.enum(currencies),
	balance: z.number(),
	balanceKnown: z.boolean().optional(),
	excludeFromAssets: z.boolean().optional(),
	investment: investmentSnapshotSchema.optional(),
	cashSnapshot: cashSnapshotSchema.optional(),
	cost: z.number().nonnegative().optional(),
	due: z.iso.date().optional(),
	paymentAccount: z.string().optional(),
	tone: z.enum(["green", "blue", "purple", "amber", "grey"]),
	source: z.string().optional()
});
export const fundFlowSchema = z.object({
	number: z.number().int().positive().safe().optional(),
	id: z.string().min(1),
	name: z.string().trim().min(1),
	kind: z.enum(["advance", "payable", "prefunded", "receivable", "resale", "transfer"]),
	currency: z.enum(currencies),
	targetCurrency: z.enum(currencies).optional(),
	from: z.string().trim().min(1),
	via: z.string().trim().min(1).optional(),
	to: z.string().trim().min(1),
	fromAccount: z.string().optional(),
	toAccount: z.string().optional(),
	expectedIn: z.number().nonnegative(),
	expectedOut: z.number().nonnegative(),
	externalPaid: z.number().nonnegative().optional(),
	origin: z.string().optional(),
	automatic: z.boolean().optional(),
	matchReason: z.string().optional()
});
const fundLinkSchema = z.object({
	id: z.string(),
	side: z.enum(["receive", "purchase", "out", "in", "pair"])
});
export type FundFlow = z.infer<typeof fundFlowSchema>;
export type FundLink = z.infer<typeof fundLinkSchema>;
export function isFlowTransfer(row: Transaction) {
	return !!row.flowLink && ["out", "in", "pair"].includes(row.flowLink.side);
}
export const transactionSchema = z.object({
	id: z.string(),
	date: z.iso.date(),
	sourceDate: z.iso.date().optional(),
	dateOverride: z.iso.date().optional(),
	posted: z.iso.date().optional(),
	name: z.string().trim().min(1),
	account: z.string(),
	amount: z.number().nonnegative(),
	investmentAction: investmentActionSchema.optional(),
	kind: z.enum(["expense", "income", "transfer", "advance", "repayment", "settlement", "split"]),
	status: z.enum(["pending", "waiting", "done"]),
	category: categoryNameSchema.optional(),
	subcategory: z.string().trim().min(1).max(64).optional(),
	autoSubcategory: z.boolean().optional(),
	meal: z.enum(meals).optional(),
	review: z.enum(["category", "transfer", "advance", "meal", "match", "invoice"]).optional(),
	raw: z.string().optional(),
	bankFields: z.record(z.string().min(1).max(40), z.string().max(2000)).optional(),
	memo: z.string().optional(),
	peer: z
		.object({
			account: z.string(),
			amount: z.number().positive(),
			date: z.iso.date(),
			raw: z.string().optional()
		})
		.optional(),
	reference: z.string().optional(),
	own: z.number().nonnegative().optional(),
	skip: z.boolean().optional(),
	cancelled: z.boolean().optional(),
	manual: z.boolean().optional(),
	payment: z.string().optional(),
	time: z.string().optional(),
	reserved: z.boolean().optional(),
	deferred: z.boolean().optional(),
	counterparty: z.string().optional(),
	externalCurrency: z.enum(currencies).optional(),
	externalKey: z.string().optional(),
	fundingDraft: z
		.object({
			id: z.string(),
			enabled: z.boolean(),
			mode: z.enum(["new", "existing"]),
			kind: z.enum(["advance", "resale"]).optional(),
			person: z.string(),
			merchant: z.string(),
			expected: z.string(),
			flowId: z.string(),
			side: z.enum(["receive", "purchase", "out", "in", "pair"]).optional(),
			originalKind: z.enum(["expense", "income", "transfer", "advance", "repayment", "settlement", "split"])
		})
		.optional(),
	flowLink: fundLinkSchema.optional(),
	unlinkedFlow: z.boolean().optional(),
	invoice: z
		.object({
			number: z.string(),
			date: z.iso.date(),
			amount: z.number().positive(),
			items: z.array(z.object({ name: z.string(), amount: z.number() }))
		})
		.optional(),
	details: z.array(z.object({ name: z.string(), amount: z.number() })).optional()
});
const sourceSchema = z.object({
	id: z.string(),
	name: z.string(),
	initial: z.string(),
	type: z.string(),
	status: z.enum(["ready", "auth", "manual", "off"]),
	last: z.string().optional(),
	report: z.string(),
	help: z.string().optional(),
	tone: accountSchema.shape.tone
});
const runSchema = z.object({
	id: z.string(),
	date: z.string(),
	source: z.string(),
	result: z.string(),
	count: z.number().int().nonnegative(),
	sourceId: z.string().optional(),
	trigger: z.enum(["manual", "scheduled"]).optional(),
	checks: z
		.array(
			z.object({
				sourceId: z.string(),
				name: z.string(),
				status: z.enum(["done", "error", "skipped"]),
				detail: z.string().optional(),
				trace: syncTraceSchema.optional()
			})
		)
		.optional(),
	scope: z.object({ mode: z.enum(["full", "range"]), start: z.iso.date().optional(), end: z.iso.date().optional() }).optional(),
	duplicates: z.number().optional(),
	skipped: z.number().optional(),
	rowIds: z.array(z.string()).optional(),
	account: z.string().optional()
});
const ruleSchema = z
	.object({
		id: z.string(),
		keyword: z.string().trim().min(1),
		name: z.string().trim(),
		category: categoryNameSchema,
		kind: z.enum(["merchant", "payment"]).optional(),
		applySubcategory: z.boolean().optional(),
		subcategory: z.string().trim().min(1).max(64).optional(),
		meal: z.enum(meals).optional()
	})
	.refine(rule => rule.kind !== "payment" || !!rule.name, { path: ["name"], message: "請填寫結帳方式名稱" });
export const workspaceSchema = z.object({
	transactions: z.array(transactionSchema),
	flowCases: z.array(fundFlowSchema).optional(),
	nextFlowNumber: z.number().int().positive().safe().optional(),
	accounts: z.array(accountSchema),
	sources: z.array(sourceSchema),
	runs: z.array(runSchema),
	rules: z.array(ruleSchema),
	ai: z
		.union([
			z.object({ provider: aiProviderSchema, model: z.string(), effort: z.string().optional() }),
			z.object({ provider: z.enum(["ollama", "lmstudio"]), model: z.string() }).transform(() => ({ provider: "off" as const, model: "", effort: undefined }))
		])
		.optional(),
	mcp: z
		.object({
			url: z.string(),
			enabled: z.boolean(),
			permissions: z.array(mcpPermissionSchema).optional(),
			clients: z
				.array(
					z.object({
						name: z.string(),
						enabled: z.boolean(),
						permissions: z.array(mcpPermissionSchema)
					})
				)
				.optional()
		})
		.optional(),
	schedule: z.object({ enabled: z.boolean(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
	categorySchemaVersion: z.number().int().nonnegative().optional(),
	usdTwdRates: z
		.array(z.object({ date: z.iso.date(), rate: z.number().positive().finite() }))
		.max(10000)
		.optional(),
	categories: categoryListSchema.optional()
});
export type Workspace = z.infer<typeof workspaceSchema>;
export type Transaction = z.infer<typeof transactionSchema>;
export type Account = z.infer<typeof accountSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type SyncRun = z.infer<typeof runSchema>;
export type Rule = z.infer<typeof ruleSchema>;
export type Status = Transaction["status"];
export type Kind = Transaction["kind"];
export type Category = string;

const integer = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });
const precise = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 6 });
const decimal = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
// Valuation snapshot: Bank of Taiwan spot buy/sell midpoint, not transaction FX.
// https://rate.bot.com.tw/xrt?Lang=zh-TW (2026-11-26 13:56 Asia/Taipei)
export const valuationRateDate = "2026-11-26";
export const rates = { TWD: 1, USD: 32.96, USDC: 32.96, EUR: 36.13, JPY: 0.2071 };
export const numeric = (amount: number) => decimal.format(amount);
export function money(amount: number, currency: Account["currency"] = "TWD") {
	const symbol = { TWD: "NT$", USD: "US$", USDC: "USDC", EUR: "€", JPY: "JP¥" }[currency];
	return `${amount < 0 ? "−" : ""}${symbol} ${currency === "TWD" || currency === "JPY" ? integer.format(Math.abs(amount)) : currency === "USDC" ? precise.format(Math.abs(amount)) : decimal.format(Math.abs(amount))}`;
}
export const shortDate = (date: string) => date.slice(5).replace("-", "/");
export const localTimestamp = () =>
	new Intl.DateTimeFormat("sv-SE", {
		timeZone: "Asia/Taipei",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit"
	}).format(new Date());
export function transactionCurrency(row: Transaction, accounts: Account[]) {
	return row.externalCurrency ?? accounts.find(account => account.id === row.account)?.currency ?? "TWD";
}
/**
 * Removes floating-point noise from a sum of amounts (0.1 + 0.2 → 0.3). Keeps 8 decimals, because some sources
 * (ether.fi, Polymarket) carry sub-cent amounts, so sums must not be rounded to cents.
 */
export const tidyAmount = (value: number) => Math.round(value * 1e8) / 1e8 || 0;
export function standardAmount(row: Transaction, accounts: Account[]) {
	return row.amount * rates[transactionCurrency(row, accounts)];
}
export function isMealReimbursement(row: Transaction, flows: FundFlow[] | undefined) {
	return row.flowLink?.side === "receive" && !!flows?.some(flow => flow.id === row.flowLink?.id && flow.kind === "payable" && flow.origin);
}
/**
 * Which transactions count. `reviewed`: only confirmed ones (category reports). `actual`: every booked
 * transaction, reviewed or not (the real money in and out); card authorizations still waiting to post do not count.
 */
export type CountingBasis = "reviewed" | "actual";
const counts = (row: Transaction, basis: CountingBasis) => !row.cancelled && (basis === "actual" ? row.status !== "waiting" : row.status === "done");

export function totals(rows: Transaction[], accounts: Account[], flows: FundFlow[] | undefined, basis: CountingBasis = "reviewed") {
	let income = 0;
	let expense = 0;
	for (const row of rows) {
		if (!counts(row, basis) || row.skip || isFlowTransfer(row) || isMealReimbursement(row, flows)) continue;
		if (row.kind === "income") income += standardAmount(row, accounts);
		if (row.kind === "expense") expense += standardAmount(row, accounts);
		if (row.kind === "advance" || row.kind === "split") expense += (row.own ?? 0) * rates[accounts.find(account => account.id === row.account)?.currency ?? "TWD"];
	}
	return { income: tidyAmount(income), expense: tidyAmount(expense), net: tidyAmount(income - expense) };
}
export function outstanding(rows: Transaction[], advance: Transaction) {
	const returned = rows.filter(row => row.kind === "repayment" && row.status === "done" && !row.cancelled && row.reference === advance.id).reduce((sum, row) => sum + row.amount, 0);
	return Math.max(0, tidyAmount(advance.amount - (advance.own ?? 0) - returned));
}
/**
 * An account's name with its bank in front when the name leaves it out ("子帳戶" → "國泰世華 子帳戶"), for plain-text
 * lists such as selects where the bank logo is not shown.
 */
export function accountLabel(account: Account, sources: readonly { id: string; name: string }[]) {
	const bank = account.source && sources.find(source => source.id === account.source)?.name;
	return bank && !account.name.includes(bank) ? `${bank} ${account.name}` : account.name;
}
/** Whether a paired row is the receiving side: a bank cash deposit is the bank's income and its peer is the cash it came from. */
export const receivesFromPeer = (row: Transaction) => row.kind === "income";
/** The two accounts of a paired transfer in the direction the money moved. */
export function transferLegs(row: Transaction) {
	if (!row.peer) return undefined;
	const own = { account: row.account, amount: row.amount };
	const peer = { account: row.peer.account, amount: row.peer.amount };
	return receivesFromPeer(row) ? { from: peer, to: own } : { from: own, to: peer };
}
export function balanceFor(account: Account, rows: Transaction[]) {
	return tidyAmount(
		rows.reduce((balance, row) => {
			if (row.skip || row.cancelled || row.externalCurrency || row.status === "waiting") return balance;
			// Imported bank balances already include the bank side. Only apply its cash leg: a withdrawal (bank debit)
			// adds the cash, a deposit (bank credit) takes it away.
			if (!row.manual && account.type === "現金" && isFlowTransfer(row) && !row.unlinkedFlow && row.flowLink?.side === "pair" && row.peer?.account === account.id)
				return balance + (receivesFromPeer(row) ? -row.peer.amount : row.peer.amount);
			if (!row.manual || row.status !== "done") return balance;
			if ((row.kind === "transfer" || row.kind === "settlement") && row.peer?.account === account.id) return balance + row.peer.amount;
			if (row.account !== account.id) return balance;
			return balance + (row.kind === "income" || row.kind === "repayment" ? row.amount : -row.amount);
		}, account.balance)
	);
}
export const paymentRules = [
	{ keyword: "LINE PAY", name: "LINE Pay" },
	{ keyword: "LINEPAY", name: "LINE Pay" },
	{ keyword: "JKOPAY", name: "街口支付" },
	{ keyword: "APPLE PAY", name: "Apple Pay" },
	{ keyword: "GOOGLE PAY", name: "Google Pay" },
	{ keyword: "PAYPAL", name: "PayPal" },
	{ keyword: "IPASS", name: "iPASS MONEY" }
];
export const paymentChoices = ["信用卡", "現金", "銀行轉帳", "LINE Pay", "街口支付", "Apple Pay", "Google Pay", "PayPal", "iPASS MONEY"];

export function normalizeKeyword(text: string) {
	return text
		.normalize("NFKC")
		.replace(/[‐‑‒–—−]/g, "-")
		.replace(/\s+/g, "")
		.toLowerCase();
}
export function matchKeyword(text: string, rules: Rule[], kind: "merchant" | "payment") {
	const normalized = normalizeKeyword(text);
	return rules
		.filter(rule => (rule.kind ?? "merchant") === kind && normalized.includes(normalizeKeyword(rule.keyword)))
		.toSorted((a, b) => normalizeKeyword(b.keyword).length - normalizeKeyword(a.keyword).length)[0];
}
export function getPayment(row: Transaction, accounts: Account[], rules: Rule[] = []) {
	if (row.externalCurrency) return { channel: "他人代墊", source: row.counterparty ?? "—" };
	const text = row.raw ?? row.name;
	const rule = matchKeyword(text, rules, "payment") ?? paymentRules.find(item => text.toLowerCase().includes(item.keyword.toLowerCase()));
	const account = accounts.find(item => item.id === row.account);
	const fallback = account?.type === "銀行帳戶" ? "銀行轉帳" : account?.type === "電子支付" ? account.name : (account?.type ?? "—");
	return {
		channel: row.payment ?? rule?.name ?? fallback,
		source: account?.name ?? "—",
		keyword: rule?.keyword
	};
}
export function applyRule(row: Transaction, rules: Rule[]) {
	const match = matchKeyword([row.name, row.raw, ...Object.values(row.bankFields ?? {})].filter(Boolean).join(" "), rules, "merchant");
	if (!match) return row;
	const food = match.category === "餐飲";
	const child = match.subcategory ?? (match.category === row.category ? row.subcategory : undefined);
	const meal = food ? (match.meal ?? (row.category === "餐飲" ? row.meal : undefined)) : undefined;
	return {
		...row,
		name: match.name || row.name,
		category: match.category,
		subcategory: child,
		meal,
		autoSubcategory: food ? (match.meal ? false : (row.autoSubcategory ?? !meal)) : undefined
	};
}
export function transactionStatus(row: Transaction) {
	if (row.cancelled) return "已取消";
	if (row.status === "waiting") return row.reserved ? "待入帳" : "等待明細";
	if (row.status === "pending") return "待核對";
	if (row.externalCurrency) return "已記錄";
	if (row.kind === "transfer" || row.kind === "settlement" || row.review === "match" || row.review === "invoice") return "已配對";
	return "已入帳";
}
export function cashFlow(rows: Transaction[], accounts: Account[], basis: CountingBasis = "reviewed") {
	const kinds = new Map(accounts.map(account => [account.id, account.type]));
	return tidyAmount(
		rows.reduce((sum, row) => {
			if (!counts(row, basis) || row.skip || row.externalCurrency) return sum;
			const amount = standardAmount(row, accounts);
			if (row.kind === "settlement") return sum - amount;
			if (row.kind === "transfer" || isFlowTransfer(row) || kinds.get(row.account) === "信用卡" || kinds.get(row.account) === "投資") return sum;
			return sum + (row.kind === "income" || row.kind === "repayment" ? amount : -amount);
		}, 0)
	);
}
export function assetSummary(data: Workspace, advanceReceivable?: number) {
	const tracked = data.accounts.map(account => ({
		account,
		balance: balanceFor(account, data.transactions)
	}));
	const included = tracked.filter(({ account }) => !account.excludeFromAssets);
	const known = included.filter(({ account }) => account.balanceKnown !== false);
	const sum = (items: typeof tracked) => tidyAmount(items.reduce((total, { account, balance }) => total + balance * rates[account.currency], 0));
	const cash = sum(known.filter(({ account }) => !["信用卡", "投資"].includes(account.type)));
	const localCash = sum(known.filter(({ account }) => !["信用卡", "投資"].includes(account.type) && account.currency === "TWD"));
	const investing = sum(known.filter(({ account }) => account.type === "投資"));
	const investmentKnown = !included.some(({ account }) => account.type === "投資" && account.balanceKnown === false);
	const debt = -sum(known.filter(({ account }) => account.type === "信用卡"));
	const reserved = tidyAmount(data.transactions.filter(row => row.status === "waiting" && row.reserved).reduce((total, row) => total + standardAmount(row, data.accounts), 0));
	const advances = data.transactions.filter(row => row.kind === "advance" && row.status === "done");
	const receivable = advanceReceivable ?? tidyAmount(advances.reduce((total, row) => total + standardAmount({ ...row, amount: outstanding(data.transactions, row) }, data.accounts), 0));
	const gains = known
		.filter(({ account }) => account.type === "投資")
		.reduce((total, { account, balance }) => total + (account.investment?.unrealizedPnl ?? balance - (account.cost ?? balance)) * rates[account.currency], 0);
	const availableUsd = known
		.filter(({ account }) => ["USD", "USDC"].includes(account.currency) && !["投資", "信用卡"].includes(account.type))
		.reduce((total, { account, balance }) => total + (account.cashSnapshot ? Math.min(account.cashSnapshot.available, Math.max(0, balance)) : balance), 0);
	return {
		tracked,
		included,
		availableUsd: tidyAmount(availableUsd),
		usdKnown: !included.some(({ account }) => ["USD", "USDC"].includes(account.currency) && !["投資", "信用卡"].includes(account.type) && account.balanceKnown === false),
		cash,
		localCash,
		investing,
		investmentKnown,
		debt,
		reserved,
		receivable,
		gains: tidyAmount(gains),
		available: tidyAmount(cash - debt - reserved),
		net: tidyAmount(cash + investing + receivable - debt - reserved)
	};
}

export function syncChecks(run: SyncRun, sources: Source[]): NonNullable<SyncRun["checks"]> {
	if (run.checks) return run.checks;
	const candidates = sources.filter(source => source.status !== "manual" && (run.sourceId ? source.id === run.sourceId : source.status === "ready" || source.status === "auth"));
	const partial = run.result === "部分完成";
	return candidates.map(source => {
		const failed = partial && (source.id === "wise" || source.status === "auth");
		return {
			sourceId: source.id,
			name: source.name,
			status: failed ? "error" : "done",
			detail: failed ? "需重新授權" : undefined
		};
	});
}
export function syncErrorCount(data: Workspace) {
	const last = data.runs.find(run => run.trigger === "scheduled" || run.source === "排程同步");
	return last ? syncChecks(last, data.sources).filter(item => item.status === "error").length : 0;
}
