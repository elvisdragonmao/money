import type { Sessions } from "../auth/sessions.ts";
import type { WorkspaceStore } from "../storage/database.ts";
import type { Vault } from "../storage/vault.ts";
import type { SyncService } from "../sync/service.ts";
import type { ScreenshotReader } from "../wallet/screenshots.ts";

/** Everything a route module needs. Built once in createApp. */
export type AppContext = {
	origin: string;
	secureCookies: boolean;
	workerToken?: string;
	mcpToken?: string;
	readScreenshots: ScreenshotReader;
	database: WorkspaceStore;
	vault: Vault;
	sessions: Sessions;
	sync: SyncService;
};

/**
 * Who may call an /api route. Every route is "session" unless it declares otherwise in its route config,
 * so a new route is protected by default.
 */
export type RouteAccess = "public" | "worker" | "session";
declare module "fastify" {
	interface FastifyContextConfig {
		access?: RouteAccess;
		/** Accept cross-site requests (top-level redirects from an OAuth provider). */
		crossSite?: boolean;
	}
}
