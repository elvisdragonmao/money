import { z } from "zod";
import type { Account, Workspace } from "./model.ts";

export const walletSources = ["jkpay", "ipass"] as const;
export const walletSourceSchema = z.enum(walletSources);
export type WalletSource = z.infer<typeof walletSourceSchema>;
export const walletNames: Record<WalletSource, string> = { jkpay: "街口支付", ipass: "一卡通 iPASS MONEY" };
export const walletPayment: Record<WalletSource, string> = { jkpay: "街口支付", ipass: "iPASS MONEY" };

export const screenshotTypes = ["image/png", "image/jpeg", "image/webp"] as const;
export const maxScreenshots = 12;
export const maxScreenshotBytes = 5 * 1024 * 1024;
export const maxScreenshotBatchBytes = 15 * 1024 * 1024;

export const walletEntryKinds = ["expense", "income", "transfer_in", "transfer_out"] as const;
export const walletRowsSchema = z
	.array(
		z.object({
			date: z.iso.date(),
			time: z
				.string()
				.regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)
				.nullish(),
			name: z.string().trim().min(1).max(200),
			amountMinor: z.number().int().min(1).max(100_000_000),
			kind: z.enum(walletEntryKinds),
			ref: z.string().trim().min(1).max(128).nullish()
		})
	)
	.max(300);

export function walletAccount(data: Workspace, source: WalletSource): Account {
	const id = `wallet-${source}`;
	return (
		data.accounts.find(account => account.id === id || (account.source === source && account.type === "電子支付")) ?? {
			id,
			name: walletNames[source],
			type: "電子支付",
			currency: "TWD",
			balance: 0,
			balanceKnown: false,
			tone: "blue"
		}
	);
}
