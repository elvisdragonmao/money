import { readFileSync, statSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { join } from "node:path";
import { dataDir } from "../config.ts";
import { openVault, parseCredentials } from "../storage/vault.ts";

process.umask(0o077);
const source = process.argv[2];
const path = process.env.EM_MONEY_DATABASE || join(dataDir(), "ledger.sqlite");
const passwordFile = process.env.EM_MONEY_PASSWORD_FILE;
if (!source) throw new Error("請指定憑證檔");
if (statSync(source).mode & 0o077) throw new Error("銀行憑證檔需只有檔案擁有者可讀寫");
let credentials;
try {
	credentials = parseCredentials(readFileSync(source, "utf8"));
} catch {
	throw new Error("無法讀取銀行憑證檔");
}
if (!Object.keys(credentials).length) throw new Error("找不到可辨識的銀行憑證");

async function promptPassword() {
	if (!process.stdin.isTTY) throw new Error("請從終端機執行以輸入帳本密碼，或指定 EM_MONEY_PASSWORD_FILE");
	const prompt = createInterface({ input: process.stdin, terminal: true });
	process.stderr.write("帳本密碼：");
	try {
		return await prompt.question("");
	} finally {
		prompt.close();
		process.stderr.write("\n");
	}
}

const password = passwordFile ? readFileSync(passwordFile, "utf8").trimEnd() : await promptPassword();
const vault = openVault(path);
try {
	await vault.initialize(() => password);
	const key = await vault.unlock(password, { upgrade: false });
	if (!key) throw new Error("帳本密碼不正確");
	try {
		const previous = vault.credentials(key);
		for (const bank of Object.keys(credentials) as (keyof typeof credentials)[]) {
			const oldPasskey = previous[bank]?.passkey;
			const passkey = credentials[bank]?.passkey;
			if (passkey && oldPasskey?.credentialId === passkey.credentialId) passkey.counter = Math.max(passkey.counter, oldPasskey.counter);
			previous[bank] = { ...previous[bank], ...credentials[bank] };
		}
		vault.store(key, previous);
	} finally {
		key.fill(0);
	}
	console.log(`已加密寫入 ${Object.keys(credentials).length} 個來源的憑證欄位`);
} finally {
	vault.close();
}
