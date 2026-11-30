import { refreshExchangeMatches } from "./sync/exchangeRates.ts";
import type { SyncMethods } from "@em-money/core/syncJob";
import cookie from "@fastify/cookie";
import Fastify, { type FastifyServerOptions } from "fastify";
import { z } from "zod";
import { createSessions } from "./auth/sessions.ts";
import { apiRoutes } from "./http/api.ts";
import type { AppContext } from "./http/context.ts";
import { mcpRoutes } from "./http/mcpRoutes.ts";
import { staticRoutes } from "./http/staticRoutes.ts";
import { openWorkspace } from "./storage/database.ts";
import { openVault } from "./storage/vault.ts";
import { createSyncService } from "./sync/service.ts";
import type { BankReader } from "./sync/statement.ts";
import { readWalletScreenshots, type ScreenshotReader } from "./wallet/screenshots.ts";
import { emptyWorkspace } from "./workspace/bootstrap.ts";
import { refreshStoredWorkspace } from "./workspace/startup.ts";

export type AppConfig = {
	password?: string | (() => string);
	path: string;
	origin: string;
	publicDir?: string;
	readBank: BankReader;
	configuredBanks: ReadonlySet<string>;
	syncMethods?: SyncMethods;
	readScreenshots?: ScreenshotReader;
	workerToken?: string;
	mcpToken?: string;
	timer?: boolean;
	/** Fastify trustProxy: true or comma-separated trusted proxy addresses/CIDRs. Needed behind a reverse proxy for per-client login limits. */
	trustProxy?: boolean | string;
};

/** Wires storage, sessions, sync and HTTP routes into one Fastify app. Route handlers live in ./http. */
export async function createApp(config: AppConfig) {
	const password = () => (typeof config.password === "function" ? config.password() : config.password);
	const vault = openVault(config.path);
	try {
		await vault.initialize(() => password() ?? "");
	} catch (error) {
		vault.close();
		throw error;
	}
	const options: FastifyServerOptions = { logger: false, bodyLimit: 25 * 1024 * 1024, trustProxy: config.trustProxy ?? false };
	const app = Fastify(options);
	const database = openWorkspace(config.path, emptyWorkspace());
	refreshStoredWorkspace(database);
	const sessions = createSessions(database);
	const sync = createSyncService({ ...config, password }, database, vault, sessions);
	const context: AppContext = {
		origin: config.origin,
		secureCookies: config.origin.startsWith("https:"),
		workerToken: config.workerToken,
		mcpToken: config.mcpToken,
		readScreenshots: config.readScreenshots ?? readWalletScreenshots,
		database,
		vault,
		sessions,
		sync
	};

	await app.register(cookie);
	app.setErrorHandler((error, _request, reply) => {
		if (error instanceof z.ZodError) return reply.code(400).send({ error: "資料格式有誤" });
		if ((error as { statusCode?: number }).statusCode === 413) return reply.code(413).send({ error: "資料超過大小限制" });
		return reply.code(500).send({ error: "服務處理失敗" });
	});
	await app.register(api => apiRoutes(api, context), { prefix: "/api" });
	mcpRoutes(app, context);
	if (config.publicDir) await staticRoutes(app, config.publicDir);

	if (config.timer) await refreshExchangeMatches(database);
	const stopScheduler = config.timer ? sync.startScheduler() : undefined;
	app.addHook("onClose", async () => {
		stopScheduler?.();
		await sync.close();
		sessions.close();
		vault.close();
		database.close();
	});
	return app;
}
