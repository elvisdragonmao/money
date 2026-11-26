import { createCipheriv, createDecipheriv, createHmac, createPrivateKey, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { validOtpauth } from "../lib/totp.ts";
import { bankIds, type BankId } from "../sources/registry.ts";

const passkeySchema = z.object({
	credentialId: z.string().regex(/^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|b64\.[A-Za-z0-9_-]+)$/i),
	keyType: z.literal("public-key"),
	keyAlgorithm: z.literal("ECDSA"),
	keyCurve: z.literal("P-256"),
	keyValue: z.string().min(1).max(2048).refine(value => {
		try {
			const key = createPrivateKey({ key: Buffer.from(value, "base64url"), format: "der", type: "pkcs8" });
			return key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1";
		} catch { return false; }
	}, "Passkey 私鑰格式無效"),
	rpId: z.enum(["ether.fi", "www.paypal.com"]),
	counter: z.coerce.number().int().min(0).max(0xffffffff),
	discoverable: z.enum(["true", "false"]).transform(value => value === "true").or(z.boolean()),
	userHandle: z.string().regex(/^[A-Za-z0-9_=-]+$/).max(1024)
});

const credentialSchema = z.object({
	otpauth: z.string().max(4096).refine(validOtpauth, "OTPauth 格式無效").optional(),
	mcp: z.object({ client: z.record(z.string(), z.unknown()).optional(), tokens: z.record(z.string(), z.unknown()).optional() }).optional(),
	passkey: passkeySchema.optional(),
	identity: z.string().min(1).max(128).optional(),
	username: z.string().min(1).max(256).optional(),
	password: z.string().min(1).max(256).optional(),
	address: z
		.string()
		.regex(/^0x[0-9a-f]{40}$/i)
		.optional()
});
const credentialsSchema = z.partialRecord(z.enum(bankIds), credentialSchema);
export type BankCredentials = z.infer<typeof credentialSchema>;
export type BankCredentialMap = z.infer<typeof credentialsSchema>;

const keyFrom = (password: string, salt: Uint8Array) =>
	new Promise<Buffer>((resolve, reject) => {
		scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key)));
	});
const verifier = (key: Buffer) => createHmac("sha256", key.subarray(0, 32)).update("em-money ledger authentication v1").digest();
const aad = Buffer.from("em-money bank credential vault v1");
type Record = { salt: Uint8Array; verifier: Uint8Array; nonce: Uint8Array | null; tag: Uint8Array | null; ciphertext: Uint8Array | null };

export function openVault(path: string) {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const db = new DatabaseSync(path);
	db.exec(`PRAGMA busy_timeout = 5000;
		CREATE TABLE IF NOT EXISTS bank_vault (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			salt BLOB NOT NULL, verifier BLOB NOT NULL,
			nonce BLOB, tag BLOB, ciphertext BLOB
		)`);
	const read = () => db.prepare("SELECT salt, verifier, nonce, tag, ciphertext FROM bank_vault WHERE id = 1").get() as Record | undefined;
	return {
		async initialize(password: () => string) {
			if (read()) return;
			const value = password();
			if (value.length < 12 || value.length > 256) throw new Error("請設定 12 至 256 字元的帳本密碼");
			const salt = randomBytes(16);
			const key = await keyFrom(value, salt);
			try {
				db.prepare("INSERT OR IGNORE INTO bank_vault (id, salt, verifier) VALUES (1, ?, ?)").run(salt, verifier(key));
			} finally {
				key.fill(0);
			}
		},
		async unlock(password: string) {
			const row = read();
			if (!row) return;
			const key = await keyFrom(password, row.salt);
			if (timingSafeEqual(verifier(key), row.verifier)) return key;
			key.fill(0);
		},
		credentials(key: Buffer): BankCredentialMap {
			const row = read();
			if (!row?.ciphertext || !row.nonce || !row.tag) return {};
			const decipher = createDecipheriv("aes-256-gcm", key.subarray(32), row.nonce);
			decipher.setAAD(aad);
			decipher.setAuthTag(row.tag);
			const plain = Buffer.concat([decipher.update(row.ciphertext), decipher.final()]);
			try {
				return credentialsSchema.parse(JSON.parse(plain.toString("utf8")));
			} finally {
				plain.fill(0);
			}
		},
		store(key: Buffer, credentials: BankCredentialMap) {
			const row = read();
			if (!row || !timingSafeEqual(verifier(key), row.verifier)) throw new Error("帳本密碼不正確");
			const nonce = randomBytes(12);
			const cipher = createCipheriv("aes-256-gcm", key.subarray(32), nonce);
			cipher.setAAD(aad);
			const plain = Buffer.from(JSON.stringify(credentialsSchema.parse(credentials)));
			try {
				const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
				db.prepare("UPDATE bank_vault SET nonce = ?, tag = ?, ciphertext = ? WHERE id = 1").run(nonce, cipher.getAuthTag(), ciphertext);
			} finally {
				plain.fill(0);
			}
		},
		close: () => db.close()
	};
}

export function parseCredentials(document: string) {
	if (document.trimStart().startsWith("{")) return credentialsSchema.parse(JSON.parse(document));
	const result: BankCredentialMap = {};
	for (const block of document.matchAll(/^\s*\{[\s\S]*?^\s*\}/gm)) {
		let raw: unknown;
		try { raw = JSON.parse(block[0]); } catch { continue; }
		if (!raw || typeof raw !== "object" || !("credentialId" in raw)) continue;
		let passkey;
		try { passkey = passkeySchema.parse(raw); }
		catch { throw new Error("Passkey 匯出資料格式無效"); }
		const target = passkey.rpId === "www.paypal.com" ? "paypal" : "etherfi";
		if (result[target]?.passkey) throw new Error(`${target} 有多個 Passkey，請只保留要使用的憑證`);
		result[target] = { ...result[target], passkey };
	}
	const headings: [BankId, RegExp][] = [
		["cathay", /^國泰/],
		["chinatrust", /^中國信託/],
		["line", /^LINE Bank/i],
		["taishin", /^(台新|Richart)/i],
		["post", /^(中華郵政|郵局)/],
		["jkpay", /^街口/],
		["paypal", /^PayPal/i],
		["wise", /^Wise/i],
		["etherfi", /^ether\.fi/i],
		["polymarket", /^Polymarket/i]
	];
	let bank: BankId | undefined;
	let pending: { bank: BankId; field: keyof BankCredentials; line: number } | undefined;
	const assign = (target: BankId, field: keyof BankCredentials, raw: string, line: number) => {
		const value = raw.trim().replace(/^(`+|"|')([\s\S]+)\1$/, "$2");
		if (!value) throw new Error(`第 ${line} 行的 ${target} ${field} 沒有內容`);
		const previous = result[target]?.[field];
		if (previous !== undefined && previous !== value) throw new Error(`第 ${line} 行的 ${target} ${field} 重複且內容不同`);
		result[target] = { ...result[target], [field]: value };
	};
	for (const [index, raw] of document.split(/\r\n?|\n/).entries()) {
		let line = raw.trim().replace(/^(?:#{1,6}\s+|[-*]\s+)/, "");
		if (!line || /^(?:`{3,}|~{3,})/.test(line)) continue;
		if (/^\*\*.+[:：].+\*\*$/.test(line) && !/^\*\*[^:：]+\*\*\s*[:：]/.test(line)) line = line.slice(2, -2);
		const match = line.match(
			/^(?:(PayPal|Wise|ether\.fi|Polymarket)\s+)?(?:\*\*|__)?(身分證字號|使用者代號|Username|帳號|電子郵件|Email|密碼|Password|錢包地址|Wallet Address|地址)(?:\*\*|__)?\s*[:：]\s*(.*)$/i
		);
		const next = headings.find(([, pattern]) => pattern.test(line.replace(/^(?:\*\*|__)/, "")));
		if (pending && (match || next)) throw new Error(`第 ${pending.line} 行的 ${pending.bank} ${pending.field} 沒有內容`);
		if (pending) {
			assign(pending.bank, pending.field, raw, index + 1);
			pending = undefined;
			continue;
		}
		if (next) bank = next[0];
		if (bank) {
			const uris = line.match(/otpauth:\/\/[^\s<>"\)\]`]+/gi) ?? [];
			if (uris.length > 1) throw new Error(`第 ${index + 1} 行含有多個 OTPauth`);
			const uri = uris[0];
			if (uri) {
				if (!validOtpauth(uri)) throw new Error(`第 ${index + 1} 行的 OTPauth 格式無效`);
				assign(bank, "otpauth", uri, index + 1);
				continue;
			}
		}
		if (!bank || !match) continue;
		const label = match[2];
		const field = label === "身分證字號" ? "identity" : /^(密碼|password)$/i.test(label) ? "password" : /^(錢包地址|Wallet Address|地址)$/i.test(label) ? "address" : "username";
		if (field === "address" && bank !== "polymarket") continue;
		if (match[3]) assign(bank, field, match[3], index + 1);
		else pending = { bank, field, line: index + 1 };
	}
	if (pending) throw new Error(`第 ${pending.line} 行的 ${pending.bank} ${pending.field} 沒有內容`);
	return credentialsSchema.parse(result);
}

export type Vault = ReturnType<typeof openVault>;
