import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { completeEtherfiAuthorization } from "../sources/etherfi/oauth.ts";

const callbackQuery = z.object({ state: z.string().min(32).max(256), code: z.string().min(1).max(4096).optional(), error: z.string().max(200).optional() });

export function oauthRoutes(app: FastifyInstance) {
	// ether.fi redirects the browser here, so the request is a cross-site navigation without a ledger session.
	app.get("/oauth/etherfi/callback", { config: { access: "public", crossSite: true } }, (request, reply) => {
		const query = callbackQuery.parse(request.query);
		if (!completeEtherfiAuthorization(query.state, query.error ? undefined : query.code)) return reply.code(400).send({ error: "這次回呼已處理或已失效，請回到帳本查看資料同步結果" });
		return reply
			.header("Referrer-Policy", "no-referrer")
			.type("text/plain; charset=utf-8")
			.send(query.code && !query.error ? "已收到 ether.fi 授權，請返回帳本查看同步進度。可以關閉此頁。" : "ether.fi 授權未完成，請返回帳本查看。");
	});
}
