// Encrypted credential vault and credential import.
import { cathayQueryRanges, syncRangeSchema } from "@em-money/core/syncRange";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { bankIds } from "../src/sources/registry.ts";
import { bankStatement } from "../src/sync/statement.ts";
import { emptyWorkspace } from "../src/workspace/bootstrap.ts";
import { importStatement } from "../src/sync/importStatement.ts";
import { preserveSyncedData } from "../src/workspace/merge.ts";
import { openVault, parseCredentials } from "../src/storage/vault.ts";
import { parseDepositTable } from "../src/sources/browser/depositTables.ts";
import { createSyncJobs } from "../src/sync/jobs.ts";

async function completedJob(app: Awaited<ReturnType<typeof createApp>>, headers: { cookie: string }, id: string) {
	for (let i = 0; i < 20; i++) {
		const state = (await app.inject({ url: `/api/sync/jobs/${id}`, headers })).json();
		if (state.status !== "running") return state;
		await setTimeout(10);
	}
	throw new Error("Sync job did not finish");
}

test("bank credentials are encrypted by the ledger password and absent from workspace data", async () => {
	const folder = await mkdtemp(join(tmpdir(), "em-money-vault-test-"));
	const path = join(folder, "ledger.sqlite");
	const vault = openVault(path);
	try {
		const password = "fixture-ledger-verified";
		await vault.initialize(() => password);
		assert.equal(await vault.unlock("wrong-password"), undefined);
		const key = (await vault.unlock(password))!;
		const secret = "secret-only-in-test";
		vault.store(key, { line: { username: "fixture", password: secret } });
		assert.equal(vault.credentials(key).line?.password, secret);
		key.fill(0);
		let readSecret: string | undefined;
		let readSource: string | undefined;
		const app = await createApp({
			path,
			origin: "http://localhost:4317",
			configuredBanks: new Set(["line"]),
			password: () => {
				throw Error("ledger password must come from SQLite verifier");
			},
			readBank: async (source, verification) => {
				readSecret = verification?.credentials?.()?.password;
				readSource = source;
				return { status: "skipped", detail: "測試" };
			}
		});
		try {
			const login = await app.inject({ method: "POST", url: "/api/session", payload: { password } });
			assert.equal(login.statusCode, 200, login.body);
			const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
			const workspace = await app.inject({ url: "/api/workspace", headers });
			assert.equal(workspace.body.includes(secret), false);
			const job = await app.inject({ method: "POST", url: "/api/sync/jobs", headers, payload: { source: "line", authorize: true } });
			assert.equal(job.statusCode, 202);
			const state = await completedJob(app, headers, job.json().id);
			assert.equal(state.status, "done");
			assert.equal(readSecret, secret);
			assert.equal(readSource, "line");
		} finally {
			await app.close();
		}
		assert.equal((await readFile(path)).includes(secret), false);
		assert.equal((await readFile(path)).includes(password), false);
	} finally {
		vault.close();
		await rm(folder, { recursive: true, force: true });
	}
});

test("parses source credentials without swallowing labels, links or adjacent sections", () => {
	const address = "0x" + "12".repeat(20);
	const parsed = parseCredentials(
		[
			"PayPal Username: paypal@example.test",
			"密碼: p@ss:word-1",
			"PayPal 報表說明：https://example.test/paypal",
			"",
			"Wise Username: wise@example.test",
			"**密碼**： `wise-password`",
			"Wise 報表說明：https://example.test/wise",
			"",
			"ether.fi Username: ether@example.test",
			"Password:",
			"#literal-password:with-labels*",
			"",
			"## Polymarket",
			"地址：" + address
		].join("\r\n")
	);
	assert.deepEqual(parsed.paypal, { username: "paypal@example.test", password: "p@ss:word-1" });
	assert.deepEqual(parsed.wise, { username: "wise@example.test", password: "wise-password" });
	assert.deepEqual(parsed.etherfi, { username: "ether@example.test", password: "#literal-password:with-labels*" });
	assert.deepEqual(parsed.polymarket, { address });
	assert.throws(() => parseCredentials("Wise\n密碼：\nPayPal Username: other@example.test"), /沒有內容/);
	assert.throws(() => parseCredentials("Wise\n密碼：first\n密碼：second"), /重複且內容不同/);
});

test("imports an existing ether.fi passkey into the encrypted vault without exposing key material", async () => {
	const { generateKeyPairSync } = await import("node:crypto");
	const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
	const passkey = {
		credentialId: "d548826e-79b4-db40-a3d8-11116f7e8349",
		keyType: "public-key",
		keyAlgorithm: "ECDSA",
		keyCurve: "P-256",
		keyValue: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
		rpId: "ether.fi",
		counter: "0",
		discoverable: "true",
		userHandle: Buffer.from("test-user").toString("base64url")
	};
	const credentials = parseCredentials(`ether.fi Username: test@example.invalid\n密碼: test-password\n\netherfi:\n${JSON.stringify(passkey, null, 2).replace(/\n}/, "\n          }")}`);
	assert.equal(credentials.etherfi?.passkey?.rpId, "ether.fi");
	assert.equal(credentials.etherfi?.passkey?.discoverable, true);
	assert.equal(credentials.etherfi?.username, "test@example.invalid");
	const paypal = { ...passkey, rpId: "www.paypal.com", userHandle: Buffer.alloc(88, 65).toString("base64url") };
	const both = parseCredentials(`PayPal Username: test@example.invalid\n${JSON.stringify(paypal, null, 2)}\netherfi:\n${JSON.stringify(passkey, null, 2)}`);
	assert.equal(both.paypal?.passkey?.rpId, "www.paypal.com");
	assert.equal(both.paypal?.passkey?.userHandle, paypal.userHandle);
	assert.equal(both.etherfi?.passkey?.rpId, "ether.fi");
	assert.throws(() => parseCredentials(`etherfi:\n${JSON.stringify({ ...passkey, rpId: "untrusted.invalid" }, null, 2)}`), /Passkey 匯出資料格式無效/);
	assert.throws(() => parseCredentials(`etherfi:\n${JSON.stringify({ ...passkey, keyValue: "invalid-private-key" }, null, 2)}`), /Passkey 匯出資料格式無效/);
	const vault = openVault(":memory:");
	await vault.initialize(() => "test-ledger-password");
	const key = await vault.unlock("test-ledger-password");
	assert.ok(key);
	try {
		vault.store(key, credentials);
		assert.deepEqual(vault.credentials(key), credentials);
	} finally {
		key.fill(0);
		vault.close();
	}
});

test("unlocks saved MCP credentials for unattended sync and preserves refreshed tokens", async () => {
	const { openWorkspace } = await import("../src/storage/database.ts");
	const directory = await mkdtemp(join(tmpdir(), "money-mcp-background-"));
	const path = join(directory, "ledger.sqlite");
	const password = "fixture-password-for-schedule";
	const vault = openVault(path);
	await vault.initialize(() => password);
	const key = await vault.unlock(password);
	assert.ok(key);
	try {
		vault.store(key, { etherfi: { mcp: { tokens: { access_token: "fixture-token", token_type: "Bearer" } } } });
	} finally {
		key.fill(0);
		vault.close();
	}
	const initial = emptyWorkspace();
	initial.sources = initial.sources.map(source => (source.id === "etherfi" ? { ...source, status: "ready" } : source));
	const db = openWorkspace(path, initial);
	db.close();
	let readToken = "";
	const app = await createApp({
		path,
		origin: "http://127.0.0.1:4317",
		configuredBanks: new Set(["etherfi"]),
		readBank: async (_bank, verification) => {
			readToken = String(verification?.credentials?.()?.mcp?.tokens?.access_token ?? "");
			verification?.saveCredentials?.({ mcp: { tokens: { access_token: "refreshed-fixture-token", token_type: "Bearer" } } });
			return { statement: bankStatement({ accounts: [{ key: "USD", name: "Cash", currency: "USD" }], transactions: [] }) };
		}
	});
	try {
		const login = await app.inject({ method: "POST", url: "/api/session", payload: { password } });
		const cookie = String(login.headers["set-cookie"]).split(";")[0];
		const headers = { cookie };
		const first = await app.inject({ method: "POST", url: "/api/sync", headers, payload: { source: "etherfi" } });
		assert.equal(first.statusCode, 200);
		assert.equal(readToken, "fixture-token");
		await app.inject({ method: "POST", url: "/api/sync", headers, payload: { source: "etherfi" } });
		assert.equal(readToken, "refreshed-fixture-token");
	} finally {
		await app.close();
		await rm(directory, { recursive: true, force: true });
	}
});

test("generates TOTP using RFC 6238 vectors and keeps provider OTPauth values in the encrypted vault", async () => {
	const { generateTotp, validOtpauth } = await import("../src/lib/totp.ts");
	const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
	const uri = `otpauth://totp/PayPal:fixture?secret=${secret}&issuer=PayPal&digits=8`;
	for (const [seconds, expected] of [
		[59, "94287082"],
		[1111111109, "07081804"],
		[1111111111, "14050471"],
		[1234567890, "89005924"],
		[2000000000, "69279037"],
		[20000000000, "65353130"]
	] as const)
		assert.equal(generateTotp(uri, seconds * 1000).code, expected);
	assert.equal(generateTotp(uri.replace("digits=8", "digits=6"), 59000).code, "287082");
	assert.equal(generateTotp(uri, 59000).validUntil, 60000);
	assert.equal(validOtpauth(uri.replace("totp/", "hotp/")), false);
	assert.equal(validOtpauth(uri + "&secret=duplicate"), false);
	assert.equal(validOtpauth(uri.replace("digits=8", "digits=7")), false);
	const wise = uri.replaceAll("PayPal", "Wise");
	const parsed = parseCredentials(`PayPal Username: paypal@example.test\n密碼: paypal-password\nPayPal 驗證器：${uri}\nWise Username: wise@example.test\n密碼: wise-password\n${wise}`);
	assert.equal(parsed.paypal?.otpauth, uri);
	assert.equal(parsed.wise?.otpauth, wise);
	assert.equal(parsed.paypal?.password, "paypal-password");
	const vault = openVault(":memory:");
	await vault.initialize(() => "fixture-ledger-password");
	const key = await vault.unlock("fixture-ledger-password");
	assert.ok(key);
	try {
		vault.store(key, parsed);
		assert.deepEqual(vault.credentials(key), parsed);
	} finally {
		key.fill(0);
		vault.close();
	}
});
