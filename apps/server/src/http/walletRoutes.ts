import { walletRowsSchema, walletSourceSchema } from "@em-money/core/walletImports";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { saveWallet } from "../wallet/saveWallet.ts";
import { screenshotBody, validScreenshots } from "../wallet/screenshots.ts";
import type { AppContext } from "./context.ts";

export function walletRoutes(app: FastifyInstance, { database, sessions, readScreenshots }: AppContext) {
	let importing = false;
	app.post("/wallets/:id/screenshots", async (request, reply) => {
		const source = z.object({ id: walletSourceSchema }).parse(request.params).id;
		const { images } = screenshotBody.parse(request.body);
		if (!validScreenshots(images)) return reply.code(400).send({ error: "截圖格式有誤，或超過上傳大小上限" });
		const ai = database.read().data.ai;
		if (!ai || ai.provider === "off" || !ai.model) return reply.code(409).send({ error: "請先到設定選擇 AI 模型並儲存" });
		if (importing) return reply.code(409).send({ error: "正在辨識另一批截圖" });
		importing = true;
		try {
			const result = await readScreenshots(ai, source, images);
			const owner = sessions.ownerOf(request);
			if (!owner || !sessions.active(owner)) return reply.code(401).send({ error: "請重新登入後再匯入" });
			return { ...saveWallet(database, source, walletRowsSchema.parse(result.transactions), "截圖匯入"), unreadable: result.unreadable };
		} catch (error) {
			return reply.code(502).send({ error: error instanceof Error && !(error instanceof z.ZodError) ? error.message : "無法辨識交易截圖" });
		} finally {
			importing = false;
		}
	});
}
