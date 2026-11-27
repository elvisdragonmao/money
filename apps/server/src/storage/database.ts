import { withFlowNumbers } from "@em-money/core/fundFlows";
import { withInferredMeals } from "@em-money/core/meals";
import { workspaceSchema, type Workspace } from "@em-money/core/model";
import { collectionKeys, settingKeys, type CollectionKey, type SettingKey } from "@em-money/core/workspacePatch";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { assignPositions } from "./positions.ts";
import { schemaVersion, tableOf, workspaceTables } from "./schema.ts";

type Row = { id: string };
export type TransactionQuery = { start: string; end: string; limit: number; account?: string; category?: string; status?: string };
type Stored = { id: string; position: number; version: number; data: string };

/** Lets a write proceed only when the rows it touches are unchanged since the revision the caller worked from. */
export type ChangeGuard = (store: { revision: number; rowVersion: (collection: CollectionKey, id: string) => number; settingVersion: (key: SettingKey) => number }) => boolean;

/**
 * The ledger, stored one row per transaction, account, fund flow, rule, source and sync run. Each row keeps its full
 * record in a JSON `data` column; generated columns expose the fields used for queries and indexes.
 * Every change runs in one SQLite transaction and writes only the rows that differ.
 */
export function openWorkspace(path: string, initial: Workspace) {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const db = new DatabaseSync(path);
	db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
	initialize(db, initial);

	const metaGet = db.prepare("SELECT value FROM meta WHERE key = 'revision'");
	const metaSet = db.prepare("UPDATE meta SET value = ? WHERE key = 'revision'");
	const select = Object.fromEntries(collectionKeys.map(key => [key, db.prepare(`SELECT id, position, version, data FROM ${tableOf[key]} ORDER BY position`)])) as Record<
		CollectionKey,
		ReturnType<DatabaseSync["prepare"]>
	>;
	const upsert = Object.fromEntries(
		collectionKeys.map(key => [
			key,
			db.prepare(
				`INSERT INTO ${tableOf[key]} (id, position, version, data) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET position = excluded.position, version = excluded.version, data = excluded.data`
			)
		])
	) as Record<CollectionKey, ReturnType<DatabaseSync["prepare"]>>;
	const move = Object.fromEntries(collectionKeys.map(key => [key, db.prepare(`UPDATE ${tableOf[key]} SET position = ? WHERE id = ?`)])) as Record<CollectionKey, ReturnType<DatabaseSync["prepare"]>>;
	const remove = Object.fromEntries(collectionKeys.map(key => [key, db.prepare(`DELETE FROM ${tableOf[key]} WHERE id = ?`)])) as Record<CollectionKey, ReturnType<DatabaseSync["prepare"]>>;
	const versionOf = Object.fromEntries(collectionKeys.map(key => [key, db.prepare(`SELECT version FROM ${tableOf[key]} WHERE id = ?`)])) as Record<CollectionKey, ReturnType<DatabaseSync["prepare"]>>;
	const tombstoneSet = db.prepare("INSERT INTO tombstones (collection, id, version) VALUES (?, ?, ?) ON CONFLICT(collection, id) DO UPDATE SET version = excluded.version");
	const tombstoneClear = db.prepare("DELETE FROM tombstones WHERE collection = ? AND id = ?");
	const tombstoneGet = db.prepare("SELECT version FROM tombstones WHERE collection = ? AND id = ?");
	const settingsAll = db.prepare("SELECT key, version, value FROM settings");
	const settingSet = db.prepare("INSERT INTO settings (key, version, value) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET version = excluded.version, value = excluded.value");
	const settingRemove = db.prepare("DELETE FROM settings WHERE key = ?");
	const settingVersion = db.prepare("SELECT version FROM settings WHERE key = ?");
	const sourcesSelect = db.prepare("SELECT data FROM sources ORDER BY position");
	const settingGet = db.prepare("SELECT value FROM settings WHERE key = ?");

	const revision = () => Number((metaGet.get() as { value: number }).value);
	const storedRows = (key: CollectionKey) => select[key].all() as Stored[];
	function read() {
		const data: Record<string, unknown> = {};
		for (const key of collectionKeys) data[key] = storedRows(key).map(row => JSON.parse(row.data));
		for (const row of settingsAll.all() as { key: string; value: string }[]) data[row.key] = JSON.parse(row.value);
		return { revision: revision(), data: data as Workspace };
	}

	function write(before: Workspace, after: Workspace, version: number) {
		for (const key of collectionKeys) {
			const stored = new Map(storedRows(key).map(row => [row.id, row]));
			const rows = (after[key] ?? []) as Row[];
			const previous = new Map(((before[key] ?? []) as Row[]).map(row => [row.id, row]));
			const positions = assignPositions(
				rows.map(row => row.id),
				id => stored.get(id)?.position
			);
			for (const row of rows) {
				const old = previous.get(row.id);
				const position = positions.get(row.id)!;
				const changed = old !== row && (!old || JSON.stringify(old) !== JSON.stringify(row));
				if (changed || !stored.has(row.id)) {
					upsert[key].run(row.id, position, version, JSON.stringify(row));
					tombstoneClear.run(key, row.id);
				} else if (stored.get(row.id)!.position !== position) move[key].run(position, row.id);
				stored.delete(row.id);
			}
			for (const id of stored.keys()) {
				remove[key].run(id);
				tombstoneSet.run(key, id, version);
			}
		}
		for (const key of settingKeys) {
			if (before[key] === after[key] || JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
			if (after[key] === undefined) settingRemove.run(key);
			else settingSet.run(key, version, JSON.stringify(after[key]));
		}
	}

	const store = {
		rowVersion: (collection: CollectionKey, id: string) =>
			Number((versionOf[collection].get(id) as { version: number } | undefined)?.version ?? (tombstoneGet.get(collection, id) as { version: number } | undefined)?.version ?? 0),
		settingVersion: (key: SettingKey) => Number((settingVersion.get(key) as { version: number } | undefined)?.version ?? 0)
	};

	return {
		read,
		/** Sources only, for checks that run often (scheduler, sync eligibility) and do not need the whole ledger. */
		sources: () => (sourcesSelect.all() as { data: string }[]).map(row => JSON.parse(row.data)) as Workspace["sources"],
		/** Transactions in a date range, newest first (ledger order within a day), using the date/account/category indexes. */
		transactions(query: TransactionQuery) {
			const where = ["date BETWEEN ? AND ?", "amount > 0", "coalesce(data ->> '$.skip', 0) = 0"];
			const values: (string | number)[] = [query.start, query.end];
			for (const [column, value] of [
				["account_id", query.account],
				["category", query.category],
				["status", query.status]
			] as const)
				if (value !== undefined) {
					where.push(`${column} = ?`);
					values.push(value);
				}
			values.push(query.limit);
			const rows = db.prepare(`SELECT data FROM transactions WHERE ${where.join(" AND ")} ORDER BY date DESC, position LIMIT ?`).all(...values) as { data: string }[];
			return rows.map(row => JSON.parse(row.data)) as Workspace["transactions"];
		},
		setting: <K extends SettingKey>(key: K) => {
			const row = settingGet.get(key) as { value: string } | undefined;
			return (row ? JSON.parse(row.value) : undefined) as Workspace[K];
		},
		/** Applies `fn` to the current ledger in one transaction; with a guard, only if it accepts the current row versions. */
		change(fn: (data: Workspace) => Workspace, guard?: ChangeGuard) {
			db.exec("BEGIN IMMEDIATE");
			try {
				const current = read();
				const allowed = !guard || guard({ ...store, revision: current.revision });
				if (!allowed) {
					db.exec("ROLLBACK");
					return undefined;
				}
				// Every write, from any route or sync, gets the same derived fields: flow numbers and inferred meals.
				const data = workspaceSchema.parse(withFlowNumbers(withInferredMeals(fn(current.data)), current.data));
				const next = current.revision + 1;
				write(current.data, data, next);
				metaSet.run(next);
				db.exec("COMMIT");
				return { data, revision: next };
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

export type WorkspaceStore = ReturnType<typeof openWorkspace>;

/** Creates the row tables and stores `initial` in a new database. */
function initialize(db: DatabaseSync, initial: Workspace) {
	const version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
	if (version === schemaVersion) return;
	const whole = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'workspace'").get();
	if (version !== 0 || whole) throw new Error(`不支援的帳本資料庫格式（版本 ${version}），目前版本為 ${schemaVersion}`);
	db.exec("BEGIN IMMEDIATE");
	try {
		db.exec(workspaceTables);
		const source = workspaceSchema.parse(withFlowNumbers(initial));
		db.prepare("INSERT INTO meta (key, value) VALUES ('revision', 0)").run();
		for (const key of collectionKeys) {
			const insert = db.prepare(`INSERT INTO ${tableOf[key]} (id, position, version, data) VALUES (?, ?, 0, ?)`);
			((source[key] ?? []) as Row[]).forEach((row, index) => insert.run(row.id, index + 1, JSON.stringify(row)));
		}
		const insertSetting = db.prepare("INSERT INTO settings (key, version, value) VALUES (?, 0, ?)");
		for (const key of settingKeys) if (source[key] !== undefined) insertSetting.run(key, JSON.stringify(source[key]));
		db.exec(`PRAGMA user_version = ${schemaVersion}`);
		db.exec("COMMIT");
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}
