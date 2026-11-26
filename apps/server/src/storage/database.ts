import { withFlowNumbers } from "@em-money/core/fundFlows";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { workspaceSchema, type Workspace } from "@em-money/core/model";

export function openWorkspace(path: string, initial: Workspace) {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const db = new DatabaseSync(path);
	db.exec(`
		PRAGMA journal_mode = WAL;
		PRAGMA busy_timeout = 5000;
		CREATE TABLE IF NOT EXISTS workspace (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			revision INTEGER NOT NULL,
			body TEXT NOT NULL
		);
		CREATE TABLE IF NOT EXISTS sessions (
			token_hash TEXT PRIMARY KEY,
			expires INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS schedule_runs (
			digest TEXT PRIMARY KEY
		);
	`);
	db.prepare("INSERT OR IGNORE INTO workspace (id, revision, body) VALUES (1, 0, ?)").run(JSON.stringify(withFlowNumbers(initial)));
	const select = db.prepare("SELECT revision, body FROM workspace WHERE id = 1");
	const update = db.prepare("UPDATE workspace SET revision = revision + 1, body = ? WHERE id = 1");
	const read = () => {
		const row = select.get() as { revision: number; body: string };
		return { revision: row.revision, data: workspaceSchema.parse(JSON.parse(row.body)) };
	};
	return {
		read,
		change(fn: (data: Workspace) => Workspace, expectedRevision?: number) {
			db.exec("BEGIN IMMEDIATE");
			try {
				const current = read();
				if (expectedRevision !== undefined && current.revision !== expectedRevision) {
					db.exec("ROLLBACK");
					return undefined;
				}
				const data = workspaceSchema.parse(withFlowNumbers(fn(current.data), current.data));
				update.run(JSON.stringify(data));
				db.exec("COMMIT");
				return { data, revision: current.revision + 1 };
			} catch (error) {
				db.exec("ROLLBACK");
				throw error;
			}
		},
		createSession(hash: string, now: number, expires: number) {
			db.prepare("DELETE FROM sessions WHERE expires <= ?").run(now);
			db.prepare("INSERT INTO sessions VALUES (?, ?)").run(hash, expires);
		},
		hasSession(hash: string, now: number) {
			return Boolean(db.prepare("SELECT token_hash FROM sessions WHERE token_hash = ? AND expires > ?").get(hash, now));
		},
		revokeSession(hash: string) {
			db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
		},
		claimSchedule(date: string) {
			const result = db.prepare("INSERT OR IGNORE INTO schedule_runs VALUES (?)").run(date);
			return Number(result.changes) === 1;
		},
		close: () => db.close()
	};
}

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
						date: row.date,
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

export type WorkspaceStore = ReturnType<typeof openWorkspace>;
