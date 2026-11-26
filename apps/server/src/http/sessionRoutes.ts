import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sessionCookie, sessionMs } from "../auth/sessions.ts";
import type { AppContext } from "./context.ts";

const authBody = z.object({ password: z.string().min(1).max(256) });

export function sessionRoutes(app: FastifyInstance, { sessions, vault, sync, secureCookies }: AppContext) {
	const failures = { count: 0, reset: 0 };
	const view = (authenticated: boolean) => ({ backend: true as const, authenticated, syncMethods: authenticated ? sync.syncMethods : {} });
	const cookieOptions = { path: "/", httpOnly: true, sameSite: "strict", secure: secureCookies } as const;

	app.get("/session", { config: { access: "public" } }, request => {
		const owner = sessions.ownerOf(request);
		return view(!!owner && sessions.active(owner));
	});
	app.post("/session", { config: { access: "public" } }, async (request, reply) => {
		const now = Date.now();
		if (failures.reset <= now) {
			failures.reset = now + 5 * 60 * 1000;
			failures.count = 0;
		}
		if (failures.count >= 8) return reply.code(429).send({ error: "嘗試次數過多，請稍後再試" });
		const { password } = authBody.parse(request.body);
		failures.count++;
		const key = await vault.unlock(password);
		if (!key) return reply.code(401).send({ error: "密碼不正確" });
		const previous = sessions.ownerOf(request);
		if (previous) sessions.end(previous);
		const token = sessions.start(key, now);
		failures.count = 0;
		return reply.setCookie(sessionCookie, token, { ...cookieOptions, maxAge: sessionMs / 1000 }).send(view(true));
	});
	app.delete("/session", { config: { access: "public" } }, (request, reply) => {
		const owner = sessions.ownerOf(request);
		if (owner) sessions.end(owner);
		return reply.clearCookie(sessionCookie, cookieOptions).send(view(false));
	});
}
