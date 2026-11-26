import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { bankIds, bankUrls } from "../sources/registry.ts";
import type { AppContext } from "./context.ts";

const sourceBody = z.object({ status: z.enum(["off", "auth"]) });

export function sourceRoutes(app: FastifyInstance, { database, sessions, vault, sync }: AppContext) {
	app.post("/sources/:id", (request, reply) => {
		const id = z.object({ id: z.enum(bankIds) }).parse(request.params).id;
		const { status } = sourceBody.parse(request.body);
		if (!sync.available(id)) return reply.code(409).send({ error: "此來源尚未接入" });
		if (id === "etherfi" && status === "off") {
			// Revoking ether.fi drops the stored OAuth tokens so the next connection has to be authorized again.
			const owner = sessions.ownerOf(request);
			const key = owner && sessions.key(owner);
			if (key) {
				const credentials = vault.credentials(key);
				if (credentials.etherfi?.mcp) {
					credentials.etherfi.mcp.tokens = undefined;
					vault.store(key, credentials);
				}
			}
		}
		const state = database.change(current => ({
			...current,
			sources: current.sources.map(source => (source.id === id ? { ...source, status } : source))
		}))!;
		return { ...state, authorizationUrl: status === "auth" ? bankUrls[id] : undefined };
	});
}
