import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { loadModelCatalog } from "../ai/modelCatalog.ts";

export function aiRoutes(app: FastifyInstance) {
	app.get("/ai/models", async (request, reply) => {
		const provider = z.object({ provider: z.enum(["codex", "openai"]) }).parse(request.query).provider;
		try {
			return { models: await loadModelCatalog(provider) };
		} catch (error) {
			return reply.code(502).send({ error: error instanceof Error && !(error instanceof z.ZodError) ? error.message : "無法讀取模型清單" });
		}
	});
}
