import { refreshExchangeMatches } from "../sync/exchangeRates.ts";
import { syncRangeSchema } from "@em-money/core/syncRange";
import { walletSourceSchema } from "@em-money/core/walletImports";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { bankIds } from "../sources/registry.ts";
import { applySync } from "../sync/importStatement.ts";
import { bankStatement } from "../sync/statement.ts";
import type { AppContext } from "./context.ts";

const bankId = z.enum(bankIds);
const syncBody = z.object({ source: bankId.optional(), range: syncRangeSchema.optional() }).default({});
const syncJobBody = z
	.object({
		source: bankId.optional(),
		sources: z
			.array(bankId)
			.min(1)
			.max(bankIds.length)
			.refine(ids => new Set(ids).size === ids.length)
			.optional(),
		authorize: z.boolean().optional(),
		range: syncRangeSchema.optional()
	})
	.refine(value => !(value.source && value.sources) && (!value.authorize || value.source !== undefined || value.sources !== undefined))
	.default({});
const jobParams = z.object({ id: z.uuid() });
const challengeParams = jobParams.extend({ challenge: z.uuid() });
const challengeBody = z.object({ code: z.string().trim().min(1).max(16) }).nullable();

export function syncRoutes(app: FastifyInstance, { database, sessions, sync }: AppContext) {
	const { jobs } = sync;
	const owner = (request: Parameters<typeof sessions.ownerOf>[0]) => sessions.ownerOf(request)!;

	app.post("/sync", async (request, reply) => {
		const scope = syncBody.parse(request.body);
		if (!sync.eligibleSources(scope).length) return reply.code(409).send({ error: sync.unavailable(scope) });
		const current = await sync.sync("manual", scope);
		return current ?? reply.code(409).send({ error: "正在同步" });
	});
	app.post("/sync/jobs", (request, reply) => {
		const scope = syncJobBody.parse(request.body);
		if (!sync.eligibleSources(scope).length) return reply.code(409).send({ error: sync.unavailable(scope) });
		// A scheduled, MCP or /api/sync run holds the sync lock without a job; starting a job now would only fail.
		if (sync.isSyncing() && !jobs.running()) return reply.code(409).send({ error: "正在同步" });
		const job = jobs.start(owner(request), scope);
		return job ? reply.code(202).send(job) : reply.code(409).send({ error: "正在同步" });
	});
	app.get("/sync/jobs/:id", (request, reply) => {
		const { id } = jobParams.parse(request.params);
		return jobs.read(owner(request), id) ?? reply.code(404).send({ error: "找不到這次同步" });
	});
	app.get("/sync/jobs/:id/challenges/:challenge/image", (request, reply) => {
		const { id, challenge } = challengeParams.parse(request.params);
		const image = jobs.image(owner(request), id, challenge);
		if (!image) return reply.code(404).send({ error: "驗證圖片已失效" });
		return reply.type("image/png").send(image);
	});
	app.post("/sync/jobs/:id/challenges/:challenge", (request, reply) => {
		const { id, challenge } = challengeParams.parse(request.params);
		const answer = challengeBody.parse(request.body);
		const result = jobs.answer(owner(request), id, challenge, answer?.code);
		if (result === "missing") return reply.code(409).send({ error: "這次驗證已失效" });
		if (result === "invalid") return reply.code(400).send({ error: "請確認驗證碼格式" });
		return reply.code(204).send();
	});

	// Statements pushed by an external sync worker that holds EM_MONEY_WORKER_TOKEN.
	app.post("/connector-result/:id", { config: { access: "worker" } }, async (request, reply) => {
		const bank = z.object({ id: bankId }).parse(request.params).id;
		if (walletSourceSchema.safeParse(bank).success) return reply.code(409).send({ error: "此錢包使用截圖或 MCP 匯入" });
		// Only sources listed in EM_MONEY_CONNECTED_BANKS may receive statements, so a worker cannot create unconnected banks.
		if (!sync.available(bank)) return reply.code(409).send({ error: "此來源尚未接入" });
		const statement = bankStatement(request.body);
		if (database.sources().find(source => source.id === bank)?.status === "off") return reply.code(409).send({ error: "來源已撤銷" });
		const after = database.change(current => applySync(current, [{ bank, outcome: { statement } }], "manual").data)!;
		await refreshExchangeMatches(database);
		const run = after.data.runs[0];
		return { result: run.result, count: run.count, duplicates: run.duplicates };
	});
}
