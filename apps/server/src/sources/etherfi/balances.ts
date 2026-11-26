import { z } from "zod";
import { cashSnapshotSchema } from "@em-money/core/cash";
import { localTimestamp } from "@em-money/core/model";
import { bankStatement, type BankStatement } from "../../sync/statement.ts";

const amount = z
	.string()
	.regex(/^\d+(?:\.\d+)?$/)
	.transform(Number)
	.pipe(z.number().finite().nonnegative());
const accountSchema = z.object({
	hasVault: z.boolean(),
	accountLabel: z.string().min(1),
	currency: z.literal("USD").optional(),
	totalBalance: amount.optional(),
	availableBalance: amount.optional(),
	borrowed: amount.optional(),
	creditLimit: amount.optional(),
	tradingPositionsIncluded: z.boolean().optional()
});
function payload(result: unknown) {
	const envelope = z
		.object({ isError: z.boolean().optional(), structuredContent: z.unknown().optional(), content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional() })
		.parse(result);
	if (envelope.isError) throw new Error("ether.fi MCP 餘額工具回報錯誤");
	if (envelope.structuredContent !== undefined) return envelope.structuredContent;
	const texts = envelope.content?.filter(item => item.type === "text");
	if (texts?.length !== 1 || !texts[0].text) throw new Error("ether.fi MCP 餘額格式與預期不符");
	return JSON.parse(texts[0].text);
}
export function withEtherfiBalances(statement: BankStatement, result: unknown) {
	const account = accountSchema.parse(payload(result));
	if (
		account.hasVault &&
		(account.currency !== "USD" || account.totalBalance === undefined || account.availableBalance === undefined || account.borrowed === undefined || account.creditLimit === undefined)
	)
		throw new Error("ether.fi MCP 未提供完整的 USD 餘額欄位");
	const snapshot = cashSnapshotSchema.parse({
		accountLabel: account.accountLabel,
		assets: account.totalBalance ?? 0,
		available: account.availableBalance ?? 0,
		borrowed: account.borrowed ?? 0,
		creditLimit: account.creditLimit ?? 0,
		complete: !account.hasVault || account.tradingPositionsIncluded === true,
		at: localTimestamp()
	});
	const accounts = statement.accounts.some(item => item.key === "USD")
		? statement.accounts
		: [...statement.accounts, { key: "USD", name: "ether.fi Cash USD", currency: "USD" as const, type: "電子支付" as const }];
	return bankStatement({
		...statement,
		accounts: accounts.map(item =>
			item.key === "USD"
				? {
						...item,
						balanceExact: snapshot.assets - snapshot.borrowed,
						balanceMinor: Math.sign(snapshot.assets - snapshot.borrowed) * Math.round(Math.abs(snapshot.assets - snapshot.borrowed) * 100),
						cashSnapshot: snapshot
					}
				: item
		)
	});
}
