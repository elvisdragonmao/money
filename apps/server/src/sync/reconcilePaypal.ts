import type { Workspace } from "@em-money/core/model";
import { paypalCancelledStatus, paypalFundingType } from "../sources/reports/paypalTypes.ts";

/** Apply source evidence to every PayPal import, including cancellation updates arriving in a later report. */
export function reconcilePaypal(data: Workspace): Workspace {
	const accounts = new Set(data.accounts.filter(account => account.source === "paypal").map(account => account.id));
	const voidIds = new Set(
		data.transactions
			.filter(row => accounts.has(row.account) && (row.cancelled || paypalCancelledStatus(row.bankFields?.狀態 ?? row.bankFields?.status ?? "")))
			.map(row => row.bankFields?.["交易 id"] ?? row.bankFields?.["transaction id"])
			.filter(Boolean)
	);
	let changed = false;
	const transactions = data.transactions.map(row => {
		if (!accounts.has(row.account)) return row;
		const fields = row.bankFields ?? {};
		const funding = paypalFundingType(fields.類型 ?? fields.type ?? "");
		const related = fields["參考交易 id"] ?? fields["reference txn id"] ?? fields["reference transaction id"];
		const cancelled = !!row.cancelled || paypalCancelledStatus(fields.狀態 ?? fields.status ?? "") || !!(funding && related && voidIds.has(related));
		const kind = funding ? ("transfer" as const) : row.kind;
		if (kind === row.kind && cancelled === !!row.cancelled && (!cancelled || row.status === "done")) return row;
		changed = true;
		return { ...row, kind, ...(cancelled ? { cancelled: true, status: "done" as const } : kind !== row.kind ? { status: "pending" as const, review: "transfer" as const } : {}) };
	});
	return changed ? { ...data, transactions } : data;
}
