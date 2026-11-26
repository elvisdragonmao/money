import { allocateAdvanceExpenses } from "@em-money/core/fundFlows";
import { workspaceSchema } from "@em-money/core/model";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { preserveSyncedData } from "../storage/database.ts";
import type { AppContext } from "./context.ts";

const updateBody = z.object({ revision: z.number().int().nonnegative(), data: workspaceSchema });

export function workspaceRoutes(app: FastifyInstance, { database }: AppContext) {
	app.get("/workspace", () => database.read());
	app.put("/workspace", (request, reply) => {
		const { revision, data } = updateBody.parse(request.body);
		const result = database.change(current => allocateAdvanceExpenses(preserveSyncedData(current, data)), revision);
		if (!result) return reply.code(409).send({ error: "帳本已在別處更新，請重新套用這筆修改" });
		return result;
	});
}
