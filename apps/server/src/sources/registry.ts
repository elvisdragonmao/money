import type { SyncMethods } from "@em-money/core/syncJob";

// Every source the ledger knows about: its login URL, display name and how it is read.
export const bankUrls = {
	cathay: "https://www.cathaybk.com.tw/mybank/",
	chinatrust: "https://www.ctbcbank.com/twrbo/zh_tw/index.html",
	line: "https://accessibility.linebank.com.tw/login",
	taishin: "https://richart.tw/WebBank/users/login?lang=zh-tw",
	post: "https://ipost.post.gov.tw/",
	jkpay: "https://www.jkopay.com/",
	paypal: "https://www.paypal.com/tw/signin",
	wise: "https://wise.com/login/",
	etherfi: "https://www.ether.fi/app/cash/transaction-history",
	polymarket: "https://polymarket.com/"
};
export type BankId = keyof typeof bankUrls;
export const bankNames: Record<BankId, string> = {
	cathay: "國泰世華",
	chinatrust: "中國信託",
	line: "LINE Bank",
	taishin: "台新 Richart",
	post: "中華郵政",
	jkpay: "街口支付",
	paypal: "PayPal",
	wise: "Wise",
	etherfi: "ether.fi Cash",
	polymarket: "Polymarket"
};
export const bankIds = Object.keys(bankUrls) as BankId[];

export function bankSyncMethod(id: BankId): SyncMethods[string] {
	if (id === "etherfi") return "mcp";
	if (id === "polymarket") return "api";
	if (id === "jkpay") return "external";
	if (id === "paypal" || id === "wise") return "report";
	return "browser";
}

export const sourceType = (id: BankId) => (id === "polymarket" ? ("投資" as const) : ["jkpay", "paypal", "wise", "etherfi"].includes(id) ? ("電子支付" as const) : ("銀行帳戶" as const));
