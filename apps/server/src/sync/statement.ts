import { cashSnapshotSchema } from "@em-money/core/cash";
import { investmentActionSchema, investmentSnapshotSchema } from "@em-money/core/investments";
import { currencies } from "@em-money/core/model";
import type { SyncStepReporter } from "@em-money/core/syncJob";
import type { SyncRange } from "@em-money/core/syncRange";
import { z } from "zod";
import type { BankId } from "../sources/registry.ts";
import type { Verification } from "./jobs.ts";

// The normalized statement every source reader (browser, report, API or external connector) must produce.
const accountId = z.string().trim().min(1).max(120);
const accountKind = z.enum(["銀行帳戶", "信用卡", "電子支付", "投資"]);
export const stmtSchema = z
	.object({
		accounts: z
			.array(
				z.object({
					key: accountId,
					number: z
						.string()
						.regex(/^\d{8,20}$/)
						.optional(),
					name: z.string().trim().min(1).max(80),
					type: accountKind.default("銀行帳戶"),
					currency: z.enum(currencies),
					investment: investmentSnapshotSchema.optional(),
					cashSnapshot: cashSnapshotSchema.optional(),
					balanceExact: z.number().optional(),
					due: z.iso.date().optional(),
					authorizationsComplete: z.boolean().optional(),
					balanceMinor: z.number().int().optional()
				})
			)
			.min(1)
			.max(80),
		transactions: z
			.array(
				z.object({
					account: accountId,
					id: z.string().trim().min(1).max(160).optional(),
					date: z.iso.date(),
					time: z
						.string()
						.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
						.optional(),
					posted: z.iso.date().optional(),
					kind: z.enum(["income", "expense", "transfer"]).optional(),
					status: z.enum(["pending", "waiting"]).optional(),
					reserved: z.boolean().optional(),
					cancelled: z.boolean().optional(),
					memo: z.string().trim().min(1).max(500),
					bankFields: z.record(z.string().min(1).max(40), z.string().max(2000)).optional(),
					amountExact: z.number().optional(),
					investmentAction: investmentActionSchema.optional(),
					amountMinor: z.number().int()
				})
			)
			.max(25_000)
	})
	.superRefine((batch, context) => {
		for (const [index, account] of batch.accounts.entries()) {
			if (account.balanceExact !== undefined && Math.sign(account.balanceExact) * Math.round(Math.abs(account.balanceExact) * 100) !== account.balanceMinor)
				context.addIssue({ code: "custom", message: "Exact balance does not match cents", path: ["accounts", index, "balanceExact"] });
		}
		for (const [index, transaction] of batch.transactions.entries()) {
			if (transaction.amountExact !== undefined && Math.sign(transaction.amountExact) * Math.round(Math.abs(transaction.amountExact) * 100) !== transaction.amountMinor)
				context.addIssue({ code: "custom", message: "Exact source amount does not match cents", path: ["transactions", index, "amountExact"] });
			if (transaction.amountMinor !== 0 || transaction.cancelled) continue;
			if (
				transaction.amountExact === 0 &&
				transaction.kind === "transfer" &&
				transaction.investmentAction &&
				transaction.bankFields?.["非現金活動"] === "true" &&
				transaction.bankFields?.["原始金額"] === "0"
			)
				continue;
			const original = transaction.bankFields?.["原始金額"];
			if (!original || !/^-?\d+(?:\.\d+)?$/.test(original) || Math.abs(Number(original)) >= 0.005 || Number(original) === 0)
				context.addIssue({ code: "custom", message: "Zero amount requires a verifiable sub-cent source amount", path: ["transactions", index, "amountMinor"] });
		}
		const keys = new Set(batch.accounts.map(account => account.key));
		if (keys.size !== batch.accounts.length) context.addIssue({ code: "custom", message: "Repeated accounts" });
		if (batch.transactions.some(item => !keys.has(item.account))) context.addIssue({ code: "custom", message: "Unknown transaction account" });
	});
export type BankStatement = z.infer<typeof stmtSchema>;
export type BankOutcome = { statement: BankStatement } | { status: "error" | "skipped"; detail: string; requiresAuthorization?: boolean };
export type BankReader = (bank: BankId, verification?: Verification, progress?: SyncStepReporter, range?: SyncRange) => Promise<BankOutcome>;
export const bankStatement = (payload: unknown) => stmtSchema.parse(payload);
