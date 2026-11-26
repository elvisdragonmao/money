import serveStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

/** Serves the built web app and falls back to index.html for client-side routes. */
export async function staticRoutes(app: FastifyInstance, publicDir: string) {
	await app.register(serveStatic, { root: publicDir, index: "index.html" });
	app.setNotFoundHandler((request, reply) => {
		if (!request.url.startsWith("/api/") && request.method === "GET" && request.headers.accept?.includes("text/html")) return reply.sendFile("index.html");
		return reply.code(404).send({ error: "找不到此頁面" });
	});
}
