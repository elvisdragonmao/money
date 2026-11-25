import cookie from "@fastify/cookie";
import serveStatic from "@fastify/static";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { z } from "zod";
import { localTimestamp, workspaceSchema } from "../src/data/model.ts";
import { allocateAdvanceExpenses } from "../src/features/flows/fundFlows.ts";
import { applySync, bankIds, bankStatement, bankUrls, emptyWorkspace, type BankId, type BankReader } from "./bankSync.ts";
import { openWorkspace, preserveSyncedData } from "./database.ts";
import { handleMcp } from "./mcp.ts";
import { loadModelCatalog } from "./modelCatalog.ts";

const cookieName = "em_money_session";
const sessionMs = 7 * 24 * 60 * 60 * 1000;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const equal = (a: string, b: string) => timingSafeEqual(Buffer.from(hash(a), "hex"), Buffer.from(hash(b), "hex"));
const bankId = z.enum(bankIds);
const authBody = z.object({ password: z.string().min(1).max(256) });
const updateBody = z.object({ revision: z.number().int().nonnegative(), data: workspaceSchema });
const syncBody = z.object({ source: bankId.optional() }).default({});
const sourceBody = z.object({ status: z.enum(["off", "auth"]) });

export async function createApp(config: {
	password: string;
	path: string;
	origin: string;
	publicDir?: string;
	readBank: BankReader;
	configuredBanks: ReadonlySet<string>;
	workerToken?: string;
	mcpToken?: string;
	timer?: boolean;
}) {
	if (config.password.length < 12) throw new Error("帳本密碼至少需 12 個字元");
	const app = Fastify({ logger: false, bodyLimit: 25 * 1024 * 1024 });
	const database = openWorkspace(config.path, emptyWorkspace());
	const secure = config.origin.startsWith("https:");
	const failures = { count: 0, reset: 0 };
	let syncing = false;
	await app.register(cookie);

	app.addHook("onRequest", async (request, reply) => {
		const endpoint = request.url.split("?")[0];
		if (!endpoint.startsWith("/api/")) return;
		reply.header("Cache-Control", "no-store");
		reply.header("X-Content-Type-Options", "nosniff");
		if ((request.headers.origin && request.headers.origin !== config.origin) || request.headers["sec-fetch-site"] === "cross-site") {
			return reply.code(403).send({ error: "請從帳本原本的網址開啟" });
		}
		if (endpoint === "/api/health" || endpoint === "/api/session") return;
		if (endpoint.startsWith("/api/connector-result/")) {
			const authorization = request.headers.authorization;
			if (!config.workerToken || !authorization || !equal(authorization, `Bearer ${config.workerToken}`)) {
				return reply.code(401).send({ error: "需要同步工作者的授權" });
			}
			return;
		}
		const token = request.cookies[cookieName];
		if (!token || !database.hasSession(hash(token), Date.now())) return reply.code(401).send({ error: "請重新登入" });
	});
	app.setErrorHandler((error, _request, reply) => {
		if (error instanceof z.ZodError) return reply.code(400).send({ error: "資料格式有誤" });
		if ((error as { statusCode?: number }).statusCode === 413) return reply.code(413).send({ error: "資料超過大小限制" });
		return reply.code(500).send({ error: "服務處理失敗" });
	});
	app.get("/api/health", () => ({ ok: true }));
	app.get("/api/session", request => {
		const token = request.cookies[cookieName];
		return { backend: true, authenticated: !!token && database.hasSession(hash(token), Date.now()) };
	});
	app.post("/api/session", (request, reply) => {
		const now = Date.now();
		if (failures.reset <= now) {
			failures.reset = now + 5 * 60 * 1000;
			failures.count = 0;
		}
		if (failures.count >= 8) return reply.code(429).send({ error: "嘗試次數過多，請稍後再試" });
		const { password } = authBody.parse(request.body);
		if (!equal(password, config.password)) {
			failures.count++;
			return reply.code(401).send({ error: "密碼不正確" });
		}
		if (request.cookies[cookieName]) database.revokeSession(hash(request.cookies[cookieName]));
		const token = randomBytes(32).toString("base64url");
		database.createSession(hash(token), now, now + sessionMs);
		failures.count = 0;
		return reply.setCookie(cookieName, token, { path: "/", httpOnly: true, sameSite: "strict", secure, maxAge: sessionMs / 1000 }).send({ backend: true, authenticated: true });
	});
	app.delete("/api/session", (request, reply) => {
		const token = request.cookies[cookieName];
		if (token) database.revokeSession(hash(token));
		return reply.clearCookie(cookieName, { path: "/", httpOnly: true, sameSite: "strict", secure }).send({ backend: true, authenticated: false });
	});
	app.get("/api/workspace", () => database.read());
	app.put("/api/workspace", (request, reply) => {
		const { revision, data } = updateBody.parse(request.body);
		const result = database.change(current => allocateAdvanceExpenses(preserveSyncedData(current, data)), revision);
		if (!result) return reply.code(409).send({ error: "帳本已在別處更新，請重新套用這筆修改" });
		return result;
	});
	app.get("/api/ai/models", async (request, reply) => {
		const provider = z.object({ provider: z.enum(["codex", "openai"]) }).parse(request.query).provider;
		try {
			return { models: await loadModelCatalog(provider) };
		} catch (error) {
			return reply.code(502).send({ error: error instanceof Error && !(error instanceof z.ZodError) ? error.message : "無法讀取模型清單" });
		}
	});
	app.post("/api/sources/:id", (request, reply) => {
		const id = z.object({ id: bankId }).parse(request.params).id;
		const { status } = sourceBody.parse(request.body);
		const state = database.change(current => ({
			...current,
			sources: current.sources.map(source => (source.id === id ? { ...source, status } : source))
		}))!;
		return { ...state, authorizationUrl: status === "auth" ? bankUrls[id] : undefined };
	});

	async function sync(trigger: "manual" | "scheduled", source?: BankId) {
		if (syncing) return undefined;
		syncing = true;
		try {
			const { data } = database.read();
			const selected = source ? [source] : bankIds;
			const outcomes = await Promise.all(
				selected.map(async bank => ({
					bank,
					outcome: data.sources.find(item => item.id === bank)?.status === "off" ? { status: "skipped" as const, detail: "已撤銷連線" } : await config.readBank(bank)
				}))
			);
			const current = database.change(data => {
				const results = outcomes.map(item =>
					data.sources.some(source => source.id === item.bank && source.status === "off") ? { bank: item.bank, outcome: { status: "skipped" as const, detail: "已撤銷連線" } } : item
				);
				return applySync(data, results, trigger).data;
			})!;
			return current;
		} finally {
			syncing = false;
		}
	}
	app.post("/api/sync", async (request, reply) => {
		const current = await sync("manual", syncBody.parse(request.body).source);
		return current ?? reply.code(409).send({ error: "正在同步" });
	});
	app.post("/api/connector-result/:id", (request, reply) => {
		const bank = z.object({ id: bankId }).parse(request.params).id;
		const statement = bankStatement(request.body);
		const before = database.read();
		if (before.data.sources.find(source => source.id === bank)?.status === "off") return reply.code(409).send({ error: "來源已撤銷" });
		const after = database.change(current => applySync(current, [{ bank, outcome: { statement } }], "manual").data)!;
		const run = after.data.runs[0];
		return { result: run.result, count: run.count, duplicates: run.duplicates };
	});
	app.post("/mcp", (request, reply) => {
		const origin = request.headers.origin;
		if (origin && origin !== config.origin) return reply.code(403).send();
		const authorization = request.headers.authorization;
		if (!config.mcpToken || !authorization || !equal(authorization, `Bearer ${config.mcpToken}`)) {
			return reply.code(401).header("WWW-Authenticate", "Bearer").send();
		}
		return handleMcp(request, reply, {
			read: () => database.read().data,
			save: change => database.change(current => allocateAdvanceExpenses(change(current)))!.data,
			sync: async () => (await sync("manual"))?.data.runs[0] ?? { error: "正在同步" }
		});
	});
	app.route({ method: ["GET", "DELETE"], url: "/mcp", handler: (_request, reply) => reply.code(405).send() });

	if (config.publicDir) {
		await app.register(serveStatic, { root: config.publicDir, index: "index.html" });
		app.setNotFoundHandler((request, reply) => {
			if (!request.url.startsWith("/api/") && request.method === "GET" && request.headers.accept?.includes("text/html")) return reply.sendFile("index.html");
			return reply.code(404).send({ error: "找不到此頁面" });
		});
	}

	const timer =
		config.timer &&
		setInterval(() => {
			const { schedule, sources } = database.read().data;
			const [date, time] = localTimestamp().split(" ");
			if (syncing || !schedule.enabled || time !== schedule.time || !sources.some(item => item.status !== "off" && config.configuredBanks.has(item.id)) || !database.claimSchedule(date)) return;
			void sync("scheduled").catch(() => {});
		}, 30_000);
	app.addHook("onClose", async () => {
		if (timer) clearInterval(timer);
		database.close();
	});
	return app;
}
