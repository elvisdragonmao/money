import { z } from "zod";

export const categories = [
	"餐飲",
	"交通",
	"日用",
	"訂閱",
	"學習",
	"購物",
	"工作收入",
	"信用卡回饋",
	"其他"
] as const;
export const meals = ["早餐", "午餐", "晚餐", "宵夜"] as const;
export const currencies = ["TWD", "USD", "USDC"] as const;
export const statusLabels = { pending: "待核對", waiting: "等待入帳", done: "已核對" };
export const kindLabels = {
	expense: "支出",
	income: "收入",
	transfer: "本人互轉",
	advance: "代墊",
	repayment: "代墊回收"
};
export const reviewLabels = {
	category: "分類建議",
	transfer: "轉帳配對",
	advance: "代墊辨識",
	meal: "餐費缺漏",
	match: "暫存配對"
};
export const DEMO_DAY = "2026-11-24";
export const accountSchema = z.object({
	id: z.string(),
	name: z.string().trim().min(1),
	type: z.enum(["銀行帳戶", "信用卡", "電子支付", "現金", "投資"]),
	currency: z.enum(currencies),
	balance: z.number(),
	cost: z.number().nonnegative().optional(),
	due: z.iso.date().optional(),
	tone: z.enum(["green", "blue", "purple", "amber", "grey"]),
	source: z.string().optional()
});
export const transactionSchema = z.object({
	id: z.string(),
	date: z.iso.date(),
	posted: z.iso.date().optional(),
	name: z.string().trim().min(1),
	account: z.string(),
	amount: z.number().nonnegative(),
	kind: z.enum(["expense", "income", "transfer", "advance", "repayment"]),
	status: z.enum(["pending", "waiting", "done"]),
	category: z.enum(categories).optional(),
	meal: z.enum(meals).optional(),
	review: z.enum(["category", "transfer", "advance", "meal", "match"]).optional(),
	raw: z.string().optional(),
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
	manual: z.boolean().optional()
});
const sourceSchema = z.object({
	id: z.string(),
	name: z.string(),
	initial: z.string(),
	type: z.string(),
	status: z.enum(["ready", "auth", "manual", "off"]),
	last: z.string().optional(),
	report: z.string(),
	tone: accountSchema.shape.tone
});
const runSchema = z.object({
	id: z.string(),
	date: z.string(),
	source: z.string(),
	result: z.string(),
	count: z.number().int().nonnegative()
});
const ruleSchema = z.object({
	id: z.string(),
	keyword: z.string().trim().min(1),
	name: z.string().trim().min(1),
	category: z.enum(categories)
});
export const workspaceSchema = z.object({
	transactions: z.array(transactionSchema),
	accounts: z.array(accountSchema),
	sources: z.array(sourceSchema),
	runs: z.array(runSchema),
	rules: z.array(ruleSchema),
	schedule: z.object({ enabled: z.boolean(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })
});
export type Workspace = z.infer<typeof workspaceSchema>;
export type Transaction = z.infer<typeof transactionSchema>;
export type Account = z.infer<typeof accountSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Rule = z.infer<typeof ruleSchema>;
export type Status = Transaction["status"];
export type Kind = Transaction["kind"];
export type Category = (typeof categories)[number];

const integer = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
export const rates = { TWD: 1, USD: 31.8, USDC: 31.8 };
export const numeric = (amount: number) => decimal.format(amount);
export function money(amount: number, currency: Account["currency"] = "TWD") {
	const symbol = { TWD: "NT$", USD: "US$", USDC: "USDC" }[currency];
	return `${amount < 0 ? "−" : ""}${symbol} ${currency === "TWD" ? integer.format(Math.abs(amount)) : decimal.format(Math.abs(amount))}`;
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
export function standardAmount(row: Transaction, accounts: Account[]) {
	return row.amount * rates[accounts.find(account => account.id === row.account)?.currency ?? "TWD"];
}
export function totals(rows: Transaction[], accounts: Account[]) {
	let income = 0;
	let expense = 0;
	for (const row of rows) {
		if (row.status !== "done" || row.skip) continue;
		if (row.kind === "income") income += standardAmount(row, accounts);
		if (row.kind === "expense") expense += standardAmount(row, accounts);
		if (row.kind === "advance")
			expense +=
				(row.own ?? 0) * rates[accounts.find(account => account.id === row.account)?.currency ?? "TWD"];
	}
	return { income, expense, net: income - expense };
}
export function outstanding(rows: Transaction[], advance: Transaction) {
	const returned = rows
		.filter(row => row.kind === "repayment" && row.status === "done" && row.reference === advance.id)
		.reduce((sum, row) => sum + row.amount, 0);
	return Math.max(0, advance.amount - (advance.own ?? 0) - returned);
}
export function balanceFor(account: Account, rows: Transaction[]) {
	return rows.reduce((balance, row) => {
		if (!row.manual || row.status !== "done" || row.skip) return balance;
		if (row.kind === "transfer" && row.peer?.account === account.id) return balance + row.peer.amount;
		if (row.account !== account.id) return balance;
		return balance + (row.kind === "income" || row.kind === "repayment" ? row.amount : -row.amount);
	}, account.balance);
}
export function applyRule(row: Transaction, rules: Rule[]) {
	const match = rules.find(rule => (row.raw ?? row.name).toLowerCase().includes(rule.keyword.toLowerCase()));
	return match ? { ...row, name: match.name, category: match.category } : row;
}
