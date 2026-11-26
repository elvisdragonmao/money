import { diffWorkspace } from "@em-money/core/workspacePatch";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { openWorkspace } from "../src/storage/database.ts";
import { assignPositions } from "../src/storage/positions.ts";
import { bankStatement } from "../src/sync/statement.ts";
import { emptyWorkspace } from "../src/workspace/bootstrap.ts";

const row = (id: string, name = id) => ({ id, name, date: "2026-11-20", account: "cash", amount: 12.5, kind: "expense" as const, status: "pending" as const });

test("keeps existing positions when rows are prepended or one is moved", () => {
	const stored = new Map([
		["a", 1],
		["b", 2],
		["c", 3]
	]);
	const prepended = assignPositions(["new", "a", "b", "c"], id => stored.get(id));
	assert.deepEqual([...prepended.values()], [0, 1, 2, 3]);
	const moved = assignPositions(["c", "a", "b"], id => stored.get(id));
	assert.equal(moved.get("a"), 1);
	assert.equal(moved.get("b"), 2);
	assert.ok(moved.get("c")! < 1);
});

test("stores one row per record with queryable columns and writes only changed rows", async () => {
	const directory = await mkdtemp(join(tmpdir(), "money-rows-"));
	const path = join(directory, "ledger.sqlite");
	const data = emptyWorkspace();
	data.transactions = [row("a"), row("b")];
	const db = openWorkspace(path, data);
	try {
		const changed = db.change(current => ({ ...current, transactions: [row("c"), ...current.transactions.map(item => (item.id === "a" ? { ...item, category: "餐飲" as const } : item))] }))!;
		assert.deepEqual(
			db.read().data.transactions.map(item => item.id),
			["c", "a", "b"]
		);
		const check = new DatabaseSync(path, { readOnly: true });
		const rows = check.prepare("SELECT id, version, category, amount_minor FROM transactions ORDER BY position").all() as {
			id: string;
			version: number;
			category: string | null;
			amount_minor: number;
		}[];
		assert.deepEqual(
			rows.map(item => [item.id, item.version, item.category, item.amount_minor]),
			[
				["c", changed.revision, null, 1250],
				["a", changed.revision, "餐飲", 1250],
				["b", 0, null, 1250]
			]
		);
		check.close();
	} finally {
		db.close();
		await rm(directory, { recursive: true, force: true });
	}
});

test("converts a v1 single-document ledger after backing it up, and keeps the v1 table", async () => {
	const directory = await mkdtemp(join(tmpdir(), "money-migrate-"));
	const path = join(directory, "ledger.sqlite");
	try {
		const legacy = emptyWorkspace();
		legacy.transactions = [row("old-1"), row("old-2", "午餐")];
		legacy.rules = [{ id: "rule", keyword: "午餐", name: "午餐", category: "餐飲" }];
		const v1 = new DatabaseSync(path);
		v1.exec(
			"CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL, body TEXT NOT NULL); CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL); CREATE TABLE schedule_runs (digest TEXT PRIMARY KEY);"
		);
		v1.prepare("INSERT INTO workspace VALUES (1, 41, ?)").run(JSON.stringify(legacy));
		v1.close();

		const db = openWorkspace(path, emptyWorkspace());
		const state = db.read();
		assert.equal(state.revision, 41);
		assert.deepEqual(
			state.data.transactions.map(item => item.name),
			["old-1", "午餐"]
		);
		assert.equal(state.data.rules[0].keyword, "午餐");
		db.close();

		assert.equal(readdirSync(directory).filter(name => name.includes(".v1-backup-")).length, 1);
		const check = new DatabaseSync(path, { readOnly: true });
		const tables = (check.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(item => item.name);
		assert.ok(tables.includes("workspace_v1") && !tables.includes("workspace"));
		const sums = check.prepare("SELECT count(*) AS count, sum(amount_minor) AS minor FROM transactions WHERE account_id = 'cash'").get() as { count: number; minor: number };
		assert.deepEqual({ ...sums }, { count: 2, minor: 2500 });
		check.close();

		const reopened = openWorkspace(path, emptyWorkspace());
		assert.equal(reopened.read().revision, 41);
		reopened.close();
		assert.equal(readdirSync(directory).filter(name => name.includes(".v1-backup-")).length, 1, "a migrated database is not backed up again");
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("a ledger that fails to convert is left untouched", async () => {
	const directory = await mkdtemp(join(tmpdir(), "money-migrate-bad-"));
	const path = join(directory, "ledger.sqlite");
	try {
		const v1 = new DatabaseSync(path);
		v1.exec("CREATE TABLE workspace (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, body TEXT NOT NULL)");
		v1.prepare("INSERT INTO workspace VALUES (1, 3, ?)").run(JSON.stringify({ transactions: "not a list" }));
		v1.close();
		assert.throws(() => openWorkspace(path, emptyWorkspace()), /升級失敗/);
		const check = new DatabaseSync(path, { readOnly: true });
		assert.equal((check.prepare("SELECT revision FROM workspace").get() as { revision: number }).revision, 3);
		assert.equal((check.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 0);
		assert.equal(check.prepare("SELECT name FROM sqlite_master WHERE name = 'transactions'").get(), undefined);
		check.close();
		assert.ok(existsSync(path));
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("saves row patches, accepts edits to different rows from a stale copy and rejects edits to the same row", async () => {
	const app = await createApp({
		password: "fixture-only-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		configuredBanks: new Set(["line"]),
		readBank: async () => ({ status: "skipped", detail: "尚未設定" })
	});
	try {
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password: "fixture-only-password" } });
		const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
		const put = (payload: object) => app.inject({ method: "PUT", url: "/api/workspace", headers, payload });
		const initial = (await app.inject({ url: "/api/workspace", headers })).json();

		const add = await put({ revision: initial.revision, changes: { transactions: { upsert: [row("mine")] } } });
		assert.equal(add.statusCode, 200, add.body);
		const committed = add.json();
		assert.equal(committed.base, initial.revision);
		assert.deepEqual(
			committed.changes.transactions.upsert.map((item: { id: string }) => item.id),
			["mine"]
		);

		// Another writer adds a row; a client still at the initial revision may still edit a different row.
		const other = await put({ revision: committed.revision, changes: { transactions: { upsert: [row("other")] } } });
		assert.equal(other.statusCode, 200);
		const stale = await put({ revision: committed.revision, changes: { transactions: { upsert: [{ ...row("mine"), memo: "edited" }] } } });
		assert.equal(stale.statusCode, 200, "a different row was changed meanwhile");
		const conflict = await put({ revision: committed.revision, changes: { transactions: { upsert: [{ ...row("mine"), memo: "stale" }] } } });
		assert.equal(conflict.statusCode, 409, "the same row changed after the client's revision");

		const latest = (await app.inject({ url: "/api/workspace", headers })).json();
		const removed = await put({ revision: latest.revision, changes: { transactions: { delete: ["other"] } } });
		assert.equal(removed.statusCode, 200);
		const resurrect = await put({ revision: latest.revision, changes: { transactions: { upsert: [row("other", "revived")] } } });
		assert.equal(resurrect.statusCode, 409, "a stale copy cannot bring back a deleted row");

		const legacy = await put({ revision: (await app.inject({ url: "/api/workspace", headers })).json().revision, data: { ...latest.data, transactions: [] } });
		assert.equal(legacy.statusCode, 200, "whole-ledger saves from an older open tab still work");
		assert.deepEqual(legacy.json().data.transactions, []);
	} finally {
		await app.close();
	}
});

test("the commit response turns the client's base copy into the stored ledger", async () => {
	const statement = bankStatement({
		accounts: [{ key: "checking", name: "帳戶", currency: "TWD", balanceMinor: 1000 }],
		transactions: [{ account: "checking", id: "t1", date: "2026-11-25", memo: "早餐", amountMinor: -5500 }]
	});
	const app = await createApp({
		password: "fixture-only-password",
		path: ":memory:",
		origin: "http://localhost:4317",
		configuredBanks: new Set(["line"]),
		readBank: async () => ({ statement })
	});
	try {
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password: "fixture-only-password" } });
		const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
		await app.inject({ method: "POST", url: "/api/sources/line", headers, payload: { status: "auth" } });
		const before = (await app.inject({ url: "/api/workspace", headers })).json();
		const { applyWorkspacePatch } = await import("@em-money/core/workspacePatch");
		const edited = { ...before.data, rules: [{ id: "r", keyword: "早餐", name: "早餐", category: "餐飲" }] };
		const response = (await app.inject({ method: "PUT", url: "/api/workspace", headers, payload: { revision: before.revision, changes: diffWorkspace(before.data, edited) } })).json();
		const stored = (await app.inject({ url: "/api/workspace", headers })).json();
		assert.equal(response.revision, stored.revision);
		assert.deepEqual(applyWorkspacePatch(before.data, response.changes), stored.data);
	} finally {
		await app.close();
	}
});

test("queries transactions by date range, account, category and status with SQL", () => {
	const data = emptyWorkspace();
	data.accounts.push({ id: "card", name: "卡", type: "信用卡", currency: "TWD", balance: 0, tone: "blue" });
	data.transactions = [
		{ ...row("lunch"), date: "2026-11-21", category: "餐飲" },
		{ ...row("train"), date: "2026-11-22", account: "card", category: "交通", status: "done" },
		{ ...row("old"), date: "2026-10-01" },
		{ ...row("skipped"), date: "2026-11-23", skip: true },
		{ ...row("zero"), date: "2026-11-23", amount: 0 }
	];
	const db = openWorkspace(":memory:", data);
	try {
		const ids = (query: Partial<Parameters<typeof db.transactions>[0]>) => db.transactions({ start: "2026-11-01", end: "2026-11-30", limit: 10, ...query }).map(item => item.id);
		assert.deepEqual(ids({}), ["train", "lunch"]);
		assert.deepEqual(ids({ account: "card" }), ["train"]);
		assert.deepEqual(ids({ category: "餐飲" }), ["lunch"]);
		assert.deepEqual(ids({ status: "pending" }), ["lunch"]);
		assert.deepEqual(ids({ limit: 1 }), ["train"]);
	} finally {
		db.close();
	}
});

test("upgrades a vault created with the old scrypt cost on unlock and keeps its credentials", async () => {
	const { createCipheriv, createHmac, randomBytes, scryptSync } = await import("node:crypto");
	const { openVault, vaultCost } = await import("../src/storage/vault.ts");
	const directory = await mkdtemp(join(tmpdir(), "money-vault-"));
	const path = join(directory, "ledger.sqlite");
	const password = "fixture-vault-password";
	try {
		// A vault as written before the cost column existed (N = 2^15).
		const salt = randomBytes(16);
		const oldKey = scryptSync(password, salt, 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
		const nonce = randomBytes(12);
		const cipher = createCipheriv("aes-256-gcm", oldKey.subarray(32), nonce);
		cipher.setAAD(Buffer.from("em-money bank credential vault v1"));
		const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ line: { identity: "A123456789", username: "user", password: "secret" } })), cipher.final()]);
		const legacy = new DatabaseSync(path);
		legacy.exec("CREATE TABLE bank_vault (id INTEGER PRIMARY KEY CHECK (id = 1), salt BLOB NOT NULL, verifier BLOB NOT NULL, nonce BLOB, tag BLOB, ciphertext BLOB)");
		legacy
			.prepare("INSERT INTO bank_vault VALUES (1, ?, ?, ?, ?, ?)")
			.run(salt, createHmac("sha256", oldKey.subarray(0, 32)).update("em-money ledger authentication v1").digest(), nonce, cipher.getAuthTag(), ciphertext);
		legacy.close();

		const vault = openVault(path);
		assert.equal(await vault.unlock("wrong-password-value"), undefined);
		const cliKey = await vault.unlock(password, { upgrade: false });
		assert.ok(cliKey && cliKey.equals(oldKey), "command-line unlock does not upgrade");
		const key = await vault.unlock(password);
		assert.ok(key && !key.equals(oldKey));
		assert.equal(vault.credentials(key).line?.username, "user");
		const reopened = new DatabaseSync(path, { readOnly: true });
		assert.equal((reopened.prepare("SELECT cost FROM bank_vault").get() as { cost: number }).cost, vaultCost);
		reopened.close();
		const again = await vault.unlock(password);
		assert.ok(again?.equals(key), "an upgraded vault is not upgraded again");
		vault.close();
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("every write infers meals from the day's order", () => {
	const db = openWorkspace(":memory:", emptyWorkspace());
	try {
		const food = (id: string, time: string) => ({ ...row(id), time, category: "餐飲" as const });
		const saved = db.change(current => ({ ...current, transactions: [food("first", "11:05"), food("second", "16:10")] }))!;
		assert.deepEqual(
			saved.data.transactions.map(item => [item.id, item.meal, item.autoSubcategory]),
			[
				["first", "午餐", true],
				["second", "晚餐", true]
			]
		);
		const fixed = db.change(current => ({
			...current,
			transactions: current.transactions.map(item => (item.id === "second" ? { ...item, meal: "點心" as const, subcategory: "點心", autoSubcategory: false } : item))
		}))!;
		assert.equal(fixed.data.transactions.find(item => item.id === "second")?.meal, "點心", "a meal chosen by hand is kept");
	} finally {
		db.close();
	}
});
