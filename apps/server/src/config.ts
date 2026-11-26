import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { bankIds, bankSyncMethod } from "./sources/registry.ts";
import { browserBankReader } from "./sources/browser/reader.ts";
import { connectorReader } from "./sync/connector.ts";
import type { AppConfig } from "./app.ts";

/** Reads EM_MONEY_* environment variables into the server configuration. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
	const variables = z
		.object({
			EM_MONEY_HOST: z.string().default("127.0.0.1"),
			EM_MONEY_PORT: z.coerce.number().int().min(1).max(65_535).default(4317),
			EM_MONEY_ORIGIN: z.url().optional(),
			EM_MONEY_PASSWORD: z.string().optional(),
			EM_MONEY_PASSWORD_FILE: z.string().optional(),
			EM_MONEY_DATABASE: z.string().optional(),
			EM_MONEY_POLYMARKET_WALLET: z
				.string()
				.regex(/^0x[0-9a-f]{40}$/i)
				.optional(),
			EM_MONEY_CONNECTOR: z.string().refine(isAbsolute).optional(),
			EM_MONEY_BROWSER_DIR: z.string().refine(isAbsolute).optional(),
			EM_MONEY_CHROMIUM: z.string().refine(isAbsolute).optional(),
			EM_MONEY_CONNECTED_BANKS: z.string().default(""),
			EM_MONEY_WORKER_TOKEN: z.string().min(32).optional(),
			EM_MONEY_WORKER_TOKEN_FILE: z.string().optional(),
			EM_MONEY_MCP_TOKEN: z.string().min(32).optional(),
			EM_MONEY_MCP_TOKEN_FILE: z.string().optional(),
		EM_MONEY_TRUST_PROXY: z.string().optional()
		})
		.parse(env);
	const configured = variables.EM_MONEY_CONNECTED_BANKS.split(",")
		.map(item => item.trim())
		.filter(Boolean);
	const browser = variables.EM_MONEY_BROWSER_DIR && variables.EM_MONEY_CHROMIUM;
	if (configured.length && !variables.EM_MONEY_CONNECTOR && !browser) throw new Error("已設定同步銀行，請提供瀏覽器或同步程式");
	const configuredBanks = new Set(
		z
			.array(z.enum(bankIds))
			.parse(configured)
			.filter(id => id !== "jkpay")
	);
	const syncMethods = Object.fromEntries([...configuredBanks].map(id => [id, browser ? bankSyncMethod(id) : "external"] as const));
	const readBank =
		browser && variables.EM_MONEY_BROWSER_DIR
			? browserBankReader(
					variables.EM_MONEY_BROWSER_DIR,
					browser,
					configuredBanks,
					variables.EM_MONEY_CONNECTOR ? connectorReader(variables.EM_MONEY_CONNECTOR, configuredBanks) : undefined,
					variables.EM_MONEY_POLYMARKET_WALLET
				)
			: connectorReader(variables.EM_MONEY_CONNECTOR, configuredBanks);
	const root = process.platform === "darwin" ? join(homedir(), "Library", "Application Support") : join(homedir(), ".local", "share");
	const password = () => (variables.EM_MONEY_PASSWORD_FILE ? readFileSync(variables.EM_MONEY_PASSWORD_FILE, "utf8").trimEnd() : (variables.EM_MONEY_PASSWORD ?? ""));
	const readToken = (path?: string, value?: string) => (path ? z.string().min(32).parse(readFileSync(path, "utf8").trim()) : value);
	const app: AppConfig = {
		password,
		path: variables.EM_MONEY_DATABASE ?? join(root, "em-dollar", "ledger.sqlite"),
		origin: new URL(variables.EM_MONEY_ORIGIN ?? `http://${variables.EM_MONEY_HOST}:${variables.EM_MONEY_PORT}`).origin,
		publicDir: fileURLToPath(new URL("../../web/dist", import.meta.url)),
		workerToken: readToken(variables.EM_MONEY_WORKER_TOKEN_FILE, variables.EM_MONEY_WORKER_TOKEN),
		mcpToken: readToken(variables.EM_MONEY_MCP_TOKEN_FILE, variables.EM_MONEY_MCP_TOKEN),
		readBank,
		configuredBanks,
		syncMethods,
		timer: true,
		trustProxy: trustProxy(variables.EM_MONEY_TRUST_PROXY)
	};
	return { app, host: variables.EM_MONEY_HOST, port: variables.EM_MONEY_PORT };
}

/** "true" trusts any proxy; otherwise comma-separated proxy addresses/CIDRs such as "127.0.0.1,172.16.0.0/12". */
function trustProxy(value: string | undefined) {
	if (!value || value === "false") return false;
	return value === "true" ? true : value;
}
