import { createHash } from "node:crypto";
import type { Workspace } from "@em-money/core/model";

// Older imports kept hashed account identities. Recover a number only when it
// reproduces that exact identity; a matching account-name suffix is insufficient.
export function recoverAccountNumbers(data: Workspace): Workspace {
	const candidates = new Set<string>();
	for (const row of data.transactions) {
		for (const value of Object.values(row.bankFields ?? {})) {
			for (const match of value.normalize("NFKC").matchAll(/(?<![\dA-Za-z])\d{8,20}(?![\dA-Za-z])/g)) {
				const number = match[0].replace(/^0+/, "");
				for (let width = Math.max(number.length, 8); width <= 20; width++) candidates.add(number.padStart(width, "0"));
			}
		}
	}
	let changed = false;
	const accounts = data.accounts.map(account => {
		if (account.number || !["post", "cathay", "chinatrust", "taishin"].includes(account.source ?? "")) return account;
		for (const number of candidates) {
			const input = account.source === "taishin" ? number.replace(/^0+/, "") : number;
			const key = createHash("sha256").update(`${account.source}-twd:${input}`).digest("hex");
			const id =
				"bank-" +
				createHash("sha256")
					.update(JSON.stringify([account.source, key]))
					.digest("hex")
					.slice(0, 32);
			if (id !== account.id) continue;
			changed = true;
			return { ...account, number: input };
		}
		return account;
	});
	return changed ? { ...data, accounts } : data;
}
