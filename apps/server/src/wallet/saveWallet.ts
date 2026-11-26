import type { walletRowsSchema, WalletSource } from "@em-money/core/walletImports";
import type { z } from "zod";
import type { WorkspaceStore } from "../storage/database.ts";
import { importWallet } from "./screenshots.ts";

/** Imports wallet rows (from screenshots or MCP) in one workspace change and reports how many were new. */
export function saveWallet(database: WorkspaceStore, source: WalletSource, entries: z.infer<typeof walletRowsSchema>, channel: "截圖匯入" | "MCP 匯入") {
	let result = { imported: 0, duplicates: 0 };
	const state = entries.length
		? database.change(current => {
				const imported = importWallet(current, source, entries, channel);
				result = imported.result;
				return imported.data;
			})!
		: database.read();
	return { ...state, ...result };
}
