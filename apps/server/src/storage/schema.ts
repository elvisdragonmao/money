import type { CollectionKey } from "@em-money/core/workspacePatch";

/** PRAGMA user_version. 1 (implicit 0): whole ledger in one JSON row. 2: one row per record. */
export const schemaVersion = 2;

export const tableOf: Record<CollectionKey, string> = {
	transactions: "transactions",
	accounts: "accounts",
	flowCases: "fund_flows",
	rules: "rules",
	sources: "sources",
	runs: "sync_runs"
};

/** Shared columns: `position` keeps the ledger's order, `version` is the revision that last changed the row. */
const base = `
	id TEXT PRIMARY KEY,
	position REAL NOT NULL,
	version INTEGER NOT NULL,
	data TEXT NOT NULL CHECK (json_valid(data))`;
const text = (column: string, path: string) => `${column} TEXT GENERATED ALWAYS AS (data ->> '${path}') VIRTUAL`;
const real = (column: string, path: string) => `${column} REAL GENERATED ALWAYS AS (data ->> '${path}') VIRTUAL`;
const minor = (column: string, path: string) => `${column} INTEGER GENERATED ALWAYS AS (CAST(round((data ->> '${path}') * 100) AS INTEGER)) VIRTUAL`;
const flag = (column: string, path: string) => `${column} INTEGER GENERATED ALWAYS AS (coalesce(data ->> '${path}', 0)) VIRTUAL`;

export const workspaceTables = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS transactions (${base},
	${text("date", "$.date")},
	${text("posted", "$.posted")},
	${text("time", "$.time")},
	${text("account_id", "$.account")},
	${text("name", "$.name")},
	${real("amount", "$.amount")},
	${minor("amount_minor", "$.amount")},
	${text("external_currency", "$.externalCurrency")},
	${text("kind", "$.kind")},
	${text("status", "$.status")},
	${text("review", "$.review")},
	${text("category", "$.category")},
	${text("subcategory", "$.subcategory")},
	${text("payment", "$.payment")},
	${text("external_key", "$.externalKey")},
	${text("flow_id", "$.flowLink.id")},
	${text("flow_side", "$.flowLink.side")}
);
CREATE INDEX IF NOT EXISTS transactions_date ON transactions (date);
CREATE INDEX IF NOT EXISTS transactions_account_date ON transactions (account_id, date);
CREATE INDEX IF NOT EXISTS transactions_status ON transactions (status);
CREATE INDEX IF NOT EXISTS transactions_category ON transactions (category, subcategory);
CREATE INDEX IF NOT EXISTS transactions_external_key ON transactions (external_key);
CREATE INDEX IF NOT EXISTS transactions_flow ON transactions (flow_id);
CREATE INDEX IF NOT EXISTS transactions_position ON transactions (position);

CREATE TABLE IF NOT EXISTS accounts (${base},
	${text("name", "$.name")},
	${text("type", "$.type")},
	${text("currency", "$.currency")},
	${text("source", "$.source")},
	${real("balance", "$.balance")},
	${minor("balance_minor", "$.balance")},
	${flag("excluded", "$.excludeFromAssets")}
);
CREATE INDEX IF NOT EXISTS accounts_position ON accounts (position);

CREATE TABLE IF NOT EXISTS fund_flows (${base},
	${text("number", "$.number")},
	${text("name", "$.name")},
	${text("kind", "$.kind")},
	${text("currency", "$.currency")},
	${text("origin", "$.origin")},
	${text("from_account", "$.fromAccount")},
	${text("to_account", "$.toAccount")}
);
CREATE INDEX IF NOT EXISTS fund_flows_origin ON fund_flows (origin);
CREATE INDEX IF NOT EXISTS fund_flows_position ON fund_flows (position);

CREATE TABLE IF NOT EXISTS rules (${base},
	${text("keyword", "$.keyword")},
	${text("kind", "$.kind")},
	${text("category", "$.category")}
);
CREATE INDEX IF NOT EXISTS rules_position ON rules (position);

CREATE TABLE IF NOT EXISTS sources (${base},
	${text("name", "$.name")},
	${text("status", "$.status")}
);
CREATE INDEX IF NOT EXISTS sources_position ON sources (position);

CREATE TABLE IF NOT EXISTS sync_runs (${base},
	${text("date", "$.date")},
	${text("source_id", "$.sourceId")},
	${text("result", "$.result")},
	${text("trigger", "$.trigger")}
);
CREATE INDEX IF NOT EXISTS sync_runs_position ON sync_runs (position);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, version INTEGER NOT NULL, value TEXT NOT NULL CHECK (json_valid(value)));

-- Deleted row ids with the revision that deleted them, so a stale client cannot resurrect a row.
CREATE TABLE IF NOT EXISTS tombstones (collection TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY (collection, id));

CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS schedule_runs (digest TEXT PRIMARY KEY);
`;
