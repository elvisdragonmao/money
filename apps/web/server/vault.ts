import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { bankIds, type BankId } from "./bankSync.ts";

const credentialSchema = z.object({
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
	for (const raw of document.split(/\r?\n/)) {
		const line = raw.trim().replace(/^[#*\-]+\s*/, "");
		const next = headings.find(([, pattern]) => pattern.test(line));
		if (next) bank = next[0];
		if (!bank) continue;
		const match = line.match(/^(?:(?:PayPal|Wise|ether\.fi|Polymarket)\s+)?(身分證字號|使用者代號|Username|密碼|Password|錢包地址|Wallet Address)\s*[:：]\s*(.+)$/i);
		if (!match) continue;
		const value = match[2].trim().replace(/^(`|")(.+)\1$/, "$2");
		const field = match[1] === "身分證字號" ? "identity" : /密碼|password/i.test(match[1]) ? "password" : /錢包|address/i.test(match[1]) ? "address" : "username";
		result[bank] = { ...result[bank], [field]: value };
	}
	return credentialsSchema.parse(result);
}
