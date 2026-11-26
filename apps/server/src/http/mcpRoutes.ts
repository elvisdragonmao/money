import { allocateAdvanceExpenses } from "@em-money/core/fundFlows";
import type { FastifyInstance } from "fastify";
import { sameSecret } from "../auth/sessions.ts";
import { handleMcp } from "../mcp/server.ts";
import { saveWallet } from "../wallet/saveWallet.ts";
import type { AppContext } from "./context.ts";

export function mcpRoutes(app: FastifyInstance, { origin, mcpToken, database, sync }: AppContext) {
	app.post(
		"/mcp",
		{
			bodyLimit: 4 * 1024 * 1024,
			// Checked before the body is read, so unauthenticated callers cannot make the server parse large payloads.
			onRequest: async (request, reply) => {
				if (request.headers.origin && request.headers.origin !== origin) return reply.code(403).send();
				const authorization = request.headers.authorization;
				if (!mcpToken || !authorization || !sameSecret(authorization, `Bearer ${mcpToken}`)) return reply.code(401).header("WWW-Authenticate", "Bearer").send();
			}
		},
		(request, reply) =>
			handleMcp(request, reply, {
				read: () => database.read().data,
				transactions: query => database.transactions(query),
				save: change => database.change(current => allocateAdvanceExpenses(change(current)))!.data,
				importWallet: (source, entries) => {
					const { imported, duplicates } = saveWallet(database, source, entries, "MCP 匯入");
					return { imported, duplicates };
				},
				sync: async () => (await sync.sync("manual"))?.data.runs[0] ?? { error: sync.isSyncing() ? "正在同步" : "目前沒有已授權的同步來源" }
			})
	);
	app.route({ method: ["GET", "DELETE"], url: "/mcp", handler: (_request, reply) => reply.code(405).send() });
}
