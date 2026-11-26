import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { z } from "zod";
import type { Model } from "@em-money/core/ai";
import { loadModelCatalog } from "./modelCatalog.ts";

// Stands in for the Fastify backend on the Vite dev and preview servers: reports that there is no ledger backend
// (so the app runs its local demo) and lists AI models for the settings page.
export function devBackend(): Plugin {
	const requests = new Map<string, Promise<Model[]>>();
	function install({ middlewares }: { middlewares: { use: (path: string, fn: (request: IncomingMessage, response: ServerResponse) => void) => void } }) {
		// The Vite server has no ledger backend: say so explicitly, so the app runs its local demo.
		middlewares.use("/api/session", (_request, response) => {
			response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
			response.end(JSON.stringify({ backend: false }));
		});
		middlewares.use("/api/ai/models", async (request, response) => {
			const send = (status: number, body: object) => {
				response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
				response.end(JSON.stringify(body));
			};
			const host = request.headers.host ?? "";
			const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
			const localPeer = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "");
			const { origin, "sec-fetch-site": site } = request.headers;
			const sameOrigin = !origin || origin === `http://${host}` || origin === `https://${host}`;
			if (!localHost || !localPeer || !sameOrigin || (site && site !== "same-origin" && site !== "none")) return send(403, { error: "請從本機網址讀取模型清單" });
			if (request.method !== "GET") return send(405, { error: "不支援此請求方式" });
			const provider = new URLSearchParams(request.url?.split("?")[1]).get("provider");
			if (provider !== "codex" && provider !== "openai") return send(400, { error: "請選擇模型服務" });

			let pending = requests.get(provider);
			if (!pending) {
				pending = loadModelCatalog(provider).finally(() => requests.delete(provider));
				requests.set(provider, pending);
			}
			try {
				send(200, { models: await pending });
			} catch (error) {
				const message = error instanceof Error && !(error instanceof z.ZodError) && !(error instanceof SyntaxError) ? error.message : "模型服務傳回的資料格式不支援";
				send(502, { error: message });
			}
		});
	}
	return { name: "em-money-dev-backend", configureServer: install, configurePreviewServer: install };
}
