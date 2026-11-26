import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sessionCookie, sessionMs } from "../auth/sessions.ts";
import type { AppContext } from "./context.ts";

const authBody = z.object({ password: z.string().min(1).max(256) });
const attemptWindowMs = 5 * 60 * 1000;
const attemptsPerWindow = 8;

/**
 * Login attempts per client address. Behind a reverse proxy, set EM_MONEY_TRUST_PROXY so request.ip is the real
 * client; otherwise every visitor shares the proxy's address and one bucket.
 */
function createLoginLimiter() {
	const buckets = new Map<string, { count: number; reset: number }>();
	return {
		blocked(client: string, now: number) {
			const bucket = buckets.get(client);
			return !!bucket && bucket.reset > now && bucket.count >= attemptsPerWindow;
		},
		fail(client: string, now: number) {
			if (buckets.size > 1000) for (const [key, bucket] of buckets) if (bucket.reset <= now) buckets.delete(key);
			const bucket = buckets.get(client);
			if (!bucket || bucket.reset <= now) buckets.set(client, { count: 1, reset: now + attemptWindowMs });
			else bucket.count++;
		},
		succeed(client: string) {
			buckets.delete(client);
		}
	};
}

export function sessionRoutes(app: FastifyInstance, { sessions, vault, sync, secureCookies }: AppContext) {
	const limiter = createLoginLimiter();
	const view = (authenticated: boolean) => ({ backend: true as const, authenticated, syncMethods: authenticated ? sync.syncMethods : {} });
	const cookieOptions = { path: "/", httpOnly: true, sameSite: "strict", secure: secureCookies } as const;

	app.get("/session", { config: { access: "public" } }, request => {
		const owner = sessions.ownerOf(request);
		return view(!!owner && sessions.active(owner));
	});
	app.post("/session", { config: { access: "public" }, bodyLimit: 16 * 1024 }, async (request, reply) => {
		const now = Date.now();
		if (limiter.blocked(request.ip, now)) return reply.code(429).send({ error: "嘗試次數過多，請稍後再試" });
		const { password } = authBody.parse(request.body);
		const key = await vault.unlock(password);
		if (!key) {
			limiter.fail(request.ip, now);
			return reply.code(401).send({ error: "密碼不正確" });
		}
		const previous = sessions.ownerOf(request);
		if (previous) sessions.end(previous);
		const token = sessions.start(key, now);
		limiter.succeed(request.ip);
		return reply.setCookie(sessionCookie, token, { ...cookieOptions, maxAge: sessionMs / 1000 }).send(view(true));
	});
	app.delete("/session", { config: { access: "public" } }, (request, reply) => {
		const owner = sessions.ownerOf(request);
		if (owner) sessions.end(owner);
		return reply.clearCookie(sessionCookie, cookieOptions).send(view(false));
	});
}
