import type { Workspace } from "@em-money/core/model";

/**
 * Merges a client's draft into the stored ledger without letting it change what the server owns: synced accounts
 * keep their balances and identity, synced transactions keep their bank evidence, and sources and sync runs
 * always come from the server.
 */
export function preserveSyncedData(current: Workspace, draft: Workspace): Workspace {
	const editedAccounts = new Map(draft.accounts.map(account => [account.id, account]));
	const editedTransactions = new Map(draft.transactions.map(row => [row.id, row]));
	const accounts = new Map(draft.accounts.filter(account => !account.source && !account.id.startsWith("bank-")).map(account => [account.id, account]));
	for (const account of current.accounts) {
		if (!account.source) continue;
		const edit = editedAccounts.get(account.id);
		accounts.set(account.id, { ...account, ...(edit ? { name: edit.name, excludeFromAssets: edit.excludeFromAssets, paymentAccount: edit.paymentAccount, due: edit.due } : {}) });
	}
	const transactions = new Map(draft.transactions.filter(row => !row.externalKey && !row.id.startsWith("tx-")).map(row => [row.id, row]));
	for (const row of current.transactions) {
		if (!row.externalKey) continue;
		const edit = editedTransactions.get(row.id);
		transactions.set(
			row.id,
			edit
				? {
						...edit,
						externalKey: row.externalKey,
						investmentAction: row.investmentAction,
						account: row.account,
						amount: row.amount,
						date: edit.dateOverride ?? row.sourceDate ?? row.date,
						sourceDate: row.sourceDate ?? (edit.dateOverride ? row.date : undefined),
						dateOverride: edit.dateOverride,
						time: row.time,
						posted: row.posted,
						raw: row.raw,
						bankFields: row.bankFields,
						manual: false
					}
				: row
		);
	}
	return {
		...draft,
		accounts: [...accounts.values()],
		transactions: [...transactions.values()],
		sources: current.sources,
		runs: current.runs
	};
}
