import { z } from "zod";

export const investmentLabels = {
	deposit: "入金",
	withdrawal: "出金",
	buy: "買入",
	sell: "賣出",
	split: "拆分",
	merge: "合併",
	redeem: "結算領回",
	conversion: "部位轉換",
	migration: "部位遷移",
	yield: "持倉收益",
	reward: "獎勵",
	rebate: "返佣",
	tip_in: "收到轉贈",
	tip_out: "轉贈"
} as const;
export const investmentActionSchema = z.enum(Object.keys(investmentLabels) as [keyof typeof investmentLabels, ...(keyof typeof investmentLabels)[]]);
export const investmentPositionSchema = z.object({
	id: z.string(),
	title: z.string(),
	outcome: z.string(),
	quantity: z.number().nonnegative(),
	price: z.number().nonnegative(),
	value: z.number().nonnegative(),
	cost: z.number().nonnegative(),
	realizedPnl: z.number(),
	unrealizedPnl: z.number(),
	status: z.string(),
	redeemable: z.boolean(),
	valuation: z.enum(["market", "cost"]),
	conditionId: z.string(),
	updatedAt: z.string().optional()
});
export const investmentSnapshotSchema = z.object({
	at: z.iso.datetime(),
	cash: z.number().nonnegative(),
	holdingsValue: z.number().nonnegative(),
	reportedHoldingsValue: z.number().nonnegative().optional(),
	unrealizedPnl: z.number(),
	realizedPnl: z.number().optional(),
	yieldIncome: z.number().optional(),
	pnlAt: z.iso.datetime().optional(),
	block: z.string(),
	cashTokens: z.array(z.object({ symbol: z.string(), balance: z.number().nonnegative() })).max(10),
	positions: z.array(investmentPositionSchema).max(25000),
	historyStart: z.iso.date().optional(),
	historyEnd: z.iso.date().optional(),
	activityCount: z.number().int().nonnegative()
});
export type InvestmentSnapshot = z.infer<typeof investmentSnapshotSchema>;
export type InvestmentPosition = z.infer<typeof investmentPositionSchema>;
export type InvestmentAction = keyof typeof investmentLabels;
