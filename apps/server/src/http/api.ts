import type { FastifyInstance } from "fastify";
import { sameSecret } from "../auth/sessions.ts";
import { aiRoutes } from "./aiRoutes.ts";
import type { AppContext } from "./context.ts";
import { oauthRoutes } from "./oauthRoutes.ts";
import { sessionRoutes } from "./sessionRoutes.ts";
import { sourceRoutes } from "./sourceRoutes.ts";
import { syncRoutes } from "./syncRoutes.ts";
import { walletRoutes } from "./walletRoutes.ts";
import { workspaceRoutes } from "./workspaceRoutes.ts";

/**
 * All /api routes, registered under one prefix so the guard below runs for every matched route.
 * The guard decides by the route that matched, not by the raw URL, so percent-encoded paths cannot skip it.
 */
export async function apiRoutes(app: FastifyInstance, context: AppContext) {
	app.addHook("onRequest", async (request, reply) => {
		reply.header("Cache-Control", "no-store");
		reply.header("X-Content-Type-Options", "nosniff");
		const { access = "session", crossSite = false } = request.routeOptions.config;
		if (!crossSite && ((request.headers.origin && request.headers.origin !== context.origin) || request.headers["sec-fetch-site"] === "cross-site")) {
			return reply.code(403).send({ error: "請從帳本原本的網址開啟" });
		}
		if (access === "public") return;
		if (access === "worker") {
			const authorization = request.headers.authorization;
			if (!context.workerToken || !authorization || !sameSecret(authorization, `Bearer ${context.workerToken}`)) return reply.code(401).send({ error: "需要同步工作者的授權" });
			return;
		}
		const owner = context.sessions.ownerOf(request);
		if (!owner || !context.sessions.active(owner)) return reply.code(401).send({ error: "請重新登入" });
	});

	app.get("/health", { config: { access: "public" } }, () => ({ ok: true }));
	sessionRoutes(app, context);
	oauthRoutes(app);
	workspaceRoutes(app, context);
	aiRoutes(app);
	walletRoutes(app, context);
	sourceRoutes(app, context);
	syncRoutes(app, context);
}
