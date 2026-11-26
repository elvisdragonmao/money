import { withFlowNumbers } from "../src/features/flows/fundFlows.ts";
import { recoverAccountNumbers } from "./accountNumbers.ts";
import { recognizeOwnTransfers } from "../src/data/ownTransfers.ts";
import { syncRangeSchema } from "../src/data/syncRange.ts";
import cookie from "@fastify/cookie";
import serveStatic from "@fastify/static";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { z } from "zod";
import { localTimestamp, workspaceSchema } from "../src/data/model.ts";
import { syncEvidenceSchema, type SyncMethods, type SyncStepReporter, type SyncTrace } from "../src/data/syncJob.ts";
import { walletRowsSchema, walletSourceSchema, type WalletSource } from "../src/data/walletImports.ts";
import { allocateAdvanceExpenses } from "../src/features/flows/fundFlows.ts";
import { applySync, bankIds, bankStatement, bankSyncMethod, bankUrls, emptyWorkspace, withRegisteredSources, type BankId, type BankReader } from "./bankSync.ts";
import { openWorkspace, preserveSyncedData } from "./database.ts";
import { handleMcp } from "./mcp.ts";
import { loadModelCatalog } from "./modelCatalog.ts";
import { createSyncJobs, type SyncScope, type Verification } from "./syncJobs.ts";
import { completeEtherfiAuthorization } from "./etherfiOAuth.ts";
import { openVault } from "./vault.ts";
import { importWallet, readWalletScreenshots, screenshotBody, validScreenshots, type ScreenshotReader } from "./walletImports.ts";

const cookieName = "em_money_session";
const sessionMs = 7 * 24 * 60 * 60 * 1000;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const equal = (a: string, b: string) => timingSafeEqual(Buffer.from(hash(a), "hex"), Buffer.from(hash(b), "hex"));
const bankId = z.enum(bankIds);
const authBody = z.object({ password: z.string().min(1).max(256) });
const updateBody = z.object({ revision: z.number().int().nonnegative(), data: workspaceSchema });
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
const sourceBody = z.object({ status: z.enum(["off", "auth"]) });

export async function createApp(config: {
	password?: string | (() => string);
	path: string;
	origin: string;
	publicDir?: string;
	readBank: BankReader;
	configuredBanks: ReadonlySet<string>;
	syncMethods?: SyncMethods;
	readScreenshots?: ScreenshotReader;
	workerToken?: string;
	mcpToken?: string;
	timer?: boolean;
}) {
	const vault = openVault(config.path);
	try {
		await vault.initialize(() => (typeof config.password === "function" ? config.password() : (config.password ?? "")));
	} catch (error) {
		vault.close();
		throw error;
	}
	const app = Fastify({ logger: false, bodyLimit: 25 * 1024 * 1024 });
	const database = openWorkspace(config.path, emptyWorkspace());
	const sources = new Set(database.read().data.sources.map(source => source.id));
	if (bankIds.some(id => !sources.has(id))) database.change(withRegisteredSources);
	const original = database.read().data;
	const recognized = withFlowNumbers(recognizeOwnTransfers(recoverAccountNumbers(original)));
	if (JSON.stringify(original) !== JSON.stringify(recognized)) database.change(() => recognized);
	const unlocked = new Map<string, { key: Buffer; expires: number; timer: NodeJS.Timeout }>();
	function forget(owner: string) {
		const entry = unlocked.get(owner);
		if (!entry) return;
		clearTimeout(entry.timer);
		entry.key.fill(0);
		unlocked.delete(owner);
	}
	function active(owner: string) {
		const entry = unlocked.get(owner);
		if (!entry) return false;
		const now = Date.now();
		if (entry.expires > now && database.hasSession(owner, now)) return true;
		forget(owner);
		return false;
	}
	const secure = config.origin.startsWith("https:");
	const failures = { count: 0, reset: 0 };
	let syncing = false;
	let importingWallet = false;
	const available = (id: string) => !walletSourceSchema.safeParse(id).success && config.configuredBanks.has(id);
	const syncMethods = config.syncMethods ?? Object.fromEntries(bankIds.filter(available).map(id => [id, bankSyncMethod(id)]));
	const session = (authenticated: boolean) => ({ backend: true as const, authenticated, syncMethods: authenticated ? syncMethods : {} });
	await app.register(cookie);

	app.addHook("onRequest", async (request, reply) => {
		const endpoint = request.url.split("?")[0];
		if (!endpoint.startsWith("/api/")) return;
		reply.header("Cache-Control", "no-store");
		reply.header("X-Content-Type-Options", "nosniff");
		if (endpoint === "/api/oauth/etherfi/callback" && request.method === "GET") return;
		if ((request.headers.origin && request.headers.origin !== config.origin) || request.headers["sec-fetch-site"] === "cross-site") {
			return reply.code(403).send({ error: "請從帳本原本的網址開啟" });
		}
		if (endpoint === "/api/health" || endpoint === "/api/session" || endpoint === "/api/oauth/etherfi/callback") return;
		if (endpoint.startsWith("/api/connector-result/")) {
			const authorization = request.headers.authorization;
			if (!config.workerToken || !authorization || !equal(authorization, `Bearer ${config.workerToken}`)) {
				return reply.code(401).send({ error: "需要同步工作者的授權" });
			}
			return;
		}
		const token = request.cookies[cookieName];
		if (!token || !active(hash(token))) return reply.code(401).send({ error: "請重新登入" });
	});
	app.setErrorHandler((error, _request, reply) => {
		if (error instanceof z.ZodError) return reply.code(400).send({ error: "資料格式有誤" });
		if ((error as { statusCode?: number }).statusCode === 413) return reply.code(413).send({ error: "資料超過大小限制" });
		return reply.code(500).send({ error: "服務處理失敗" });
	});
	app.get("/api/oauth/etherfi/callback", (request, reply) => {
		const query = z.object({ state: z.string().min(32).max(256), code: z.string().min(1).max(4096).optional(), error: z.string().max(200).optional() }).parse(request.query);
		if (!completeEtherfiAuthorization(query.state, query.error ? undefined : query.code)) return reply.code(400).send({ error: "這次回呼已處理或已失效，請回到帳本查看資料同步結果" });
		return reply
			.header("Cache-Control", "no-store")
			.header("Referrer-Policy", "no-referrer")
			.type("text/plain; charset=utf-8")
			.send(query.code && !query.error ? "已收到 ether.fi 授權，請返回帳本查看同步進度。可以關閉此頁。" : "ether.fi 授權未完成，請返回帳本查看。");
	});
	app.get("/api/health", () => ({ ok: true }));
	app.get("/api/session", request => {
		const token = request.cookies[cookieName];
		return session(!!token && active(hash(token)));
	});
	app.post("/api/session", async (request, reply) => {
		const now = Date.now();
		if (failures.reset <= now) {
			failures.reset = now + 5 * 60 * 1000;
			failures.count = 0;
		}
		if (failures.count >= 8) return reply.code(429).send({ error: "嘗試次數過多，請稍後再試" });
		const { password } = authBody.parse(request.body);
		failures.count++;
		const key = await vault.unlock(password);
		if (!key) {
			return reply.code(401).send({ error: "密碼不正確" });
		}
		if (request.cookies[cookieName]) {
			const owner = hash(request.cookies[cookieName]);
			jobs.cancel(owner);
			forget(owner);
			database.revokeSession(owner);
		}
		const token = randomBytes(32).toString("base64url");
		for (const [owner, entry] of unlocked) if (entry.expires <= now) forget(owner);
		const owner = hash(token);
		database.createSession(owner, now, now + sessionMs);
		const timer = setTimeout(
			() => {
				jobs.cancel(owner);
				forget(owner);
			},
			Math.max(0, now + sessionMs - Date.now())
		).unref();
		unlocked.set(owner, { key, expires: now + sessionMs, timer });
		failures.count = 0;
		return reply.setCookie(cookieName, token, { path: "/", httpOnly: true, sameSite: "strict", secure, maxAge: sessionMs / 1000 }).send(session(true));
	});
	app.delete("/api/session", (request, reply) => {
		const token = request.cookies[cookieName];
		if (token) {
			const owner = hash(token);
			jobs.cancel(owner);
			forget(owner);
			database.revokeSession(owner);
		}
		return reply.clearCookie(cookieName, { path: "/", httpOnly: true, sameSite: "strict", secure }).send(session(false));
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
	function saveWallet(source: WalletSource, entries: z.infer<typeof walletRowsSchema>, channel: "截圖匯入" | "MCP 匯入") {
		let result = { imported: 0, duplicates: 0 };
		const state = entries.length
			? database.change(current => {
					const imported = importWallet(current, source, entries, channel);
					result = imported.result;
					return imported.data;
				})!
			: database.read();
		return { ...state, ...result };
	}

	app.post("/api/wallets/:id/screenshots", async (request, reply) => {
		const source = z.object({ id: walletSourceSchema }).parse(request.params).id;
		const { images } = screenshotBody.parse(request.body);
		if (!validScreenshots(images)) return reply.code(400).send({ error: "截圖格式有誤，或超過上傳大小上限" });
		const ai = database.read().data.ai;
		if (!ai || ai.provider === "off" || !ai.model) return reply.code(409).send({ error: "請先到設定選擇 AI 模型並儲存" });
		if (importingWallet) return reply.code(409).send({ error: "正在辨識另一批截圖" });
		importingWallet = true;
		try {
			const result = await (config.readScreenshots ?? readWalletScreenshots)(ai, source, images);
			if (!active(hash(request.cookies[cookieName]!))) return reply.code(401).send({ error: "請重新登入後再匯入" });
			return { ...saveWallet(source, walletRowsSchema.parse(result.transactions), "截圖匯入"), unreadable: result.unreadable };
		} catch (error) {
			return reply.code(502).send({ error: error instanceof Error && !(error instanceof z.ZodError) ? error.message : "無法辨識交易截圖" });
		} finally {
			importingWallet = false;
		}
	});

	app.post("/api/sources/:id", (request, reply) => {
		const id = z.object({ id: bankId }).parse(request.params).id;
		const { status } = sourceBody.parse(request.body);
		if (!available(id)) return reply.code(409).send({ error: "此來源尚未接入" });
		if (id === "etherfi" && status === "off") {
			const entry = unlocked.get(hash(request.cookies[cookieName]!));
			if (entry) {
				const credentials = vault.credentials(entry.key);
				if (credentials.etherfi?.mcp) {
					credentials.etherfi.mcp.tokens = undefined;
					vault.store(entry.key, credentials);
				}
			}
		}
		const state = database.change(current => ({
			...current,
			sources: current.sources.map(source => (source.id === id ? { ...source, status } : source))
		}))!;
		return { ...state, authorizationUrl: status === "auth" ? bankUrls[id] : undefined };
	});

	function eligibleSources({ source, sources, authorize }: SyncScope) {
		const { data } = database.read();
		return (source ? [source] : (sources ?? bankIds)).filter(bank => available(bank) && (authorize || data.sources.some(item => item.id === bank && item.status === "ready")));
	}
	function unavailable(scope: SyncScope) {
		if (!scope.source) return "目前沒有已授權的同步來源";
		return available(scope.source) ? "請先完成此來源的授權" : "此來源尚未接入";
	}
	async function sync(
		trigger: "manual" | "scheduled",
		scope: SyncScope = {},
		tracking?: {
			verify: (bank: BankId, step: SyncStepReporter) => Verification;
			update: (bank: BankId, event: SyncTrace[number]) => void;
		}
	) {
		if (syncing) return undefined;
		const selected = eligibleSources(scope);
		if (!selected.length) return undefined;
		syncing = true;
		let unattendedKey: Buffer | undefined;
		const unattendedController = new AbortController();
		try {
			if (!tracking && selected.some(bank => ["etherfi", "paypal", "wise"].includes(bank))) {
				const session = [...unlocked.entries()].find(([owner]) => active(owner));
				const password = typeof config.password === "function" ? config.password() : config.password;
				unattendedKey = session ? Buffer.from(session[1].key) : password ? await vault.unlock(password) : undefined;
			}
			if (scope.authorize) database.change(data => ({ ...data, sources: data.sources.map(item => (selected.includes(item.id as BankId) ? { ...item, status: "auth" } : item)) }));
			const outcomes = await Promise.all(
				selected.map(async bank => {
					const trace: SyncTrace = [];
					const step: SyncStepReporter = (step, evidence) => {
						if (trace.length >= 255) return;
						const event = { at: Date.now(), step, evidence: syncEvidenceSchema.safeParse(evidence).data };
						trace.push(event);
						tracking?.update(bank, event);
					};
					step("start");
					const requested = scope.range?.mode === "custom" ? `${scope.range.start} ～ ${scope.range.end}` : { all: "全部可查紀錄", week: "本週", month: "本月" }[scope.range?.mode ?? "all"];
					step("range_requested", { expected: "本次要求的匯入範圍", observed: requested + "（臺北時間）" });
					const verification =
						tracking?.verify(bank, step) ??
						(["etherfi", "paypal", "wise"].includes(bank) && unattendedKey
							? {
									signal: unattendedController.signal,
									step,
									oauthRedirectUrl: `${config.origin}/api/oauth/etherfi/callback`,
									credentials: () => vault.credentials(unattendedKey!)[bank],
									saveCredentials: credentials => {
										if (database.read().data.sources.some(source => source.id === bank && source.status === "off")) throw new Error("來源已撤銷連線");
										const current = vault.credentials(unattendedKey!);
										vault.store(unattendedKey!, { ...current, [bank]: { ...current[bank], ...credentials } });
									},
									ask: async () => undefined
								}
							: undefined);
					const read = await config.readBank(bank, verification, step, scope.range).catch(() => ({ status: "error" as const, detail: "未能讀取此來源" }));
					const outcome =
						"statement" in read
							? read
							: trace.some(event => event.step === "answer_timeout")
								? { status: "error" as const, detail: "等待驗證逾時", requiresAuthorization: true }
								: trace.some(event => event.step === "answer_skipped" || event.step === "answer_cancelled")
									? { status: "skipped" as const, detail: "驗證未完成，已略過" }
									: read;
					if ("statement" in outcome) step("statement_ready");
					return { bank, outcome, trace };
				})
			);
			const current = database.change(data => {
				const results = outcomes.map(item => {
					const outcome = data.sources.some(source => source.id === item.bank && source.status === "off") ? { status: "skipped" as const, detail: "已撤銷連線" } : item.outcome;
					const event = { at: Date.now(), step: "statement" in outcome ? ("commit" as const) : outcome.status === "error" ? ("failed" as const) : ("skipped" as const) };
					return { bank: item.bank, outcome, trace: [...item.trace, event] };
				});
				return applySync(data, results, trigger).data;
			})!;
			if (tracking)
				for (const [index, check] of (current.data.runs[0]?.checks ?? []).entries()) {
					const last = check.trace?.at(-1);
					if (last) tracking.update(outcomes[index].bank, last);
				}
			return current;
		} finally {
			unattendedController.abort();
			unattendedKey?.fill(0);
			syncing = false;
		}
	}
	app.post("/api/sync", async (request, reply) => {
		const scope = syncBody.parse(request.body);
		if (!eligibleSources(scope).length) return reply.code(409).send({ error: unavailable(scope) });
		const current = await sync("manual", scope);
		return current ?? reply.code(409).send({ error: "正在同步" });
	});
	const jobs = createSyncJobs(async (owner, scope, verification, update) => {
		const run = (
			await sync("manual", scope, {
				update,
				verify: (bank, step) => ({
					...verification(bank, step),
					oauthRedirectUrl: `${config.origin}/api/oauth/etherfi/callback`,
					saveCredentials: credentials => {
						const entry = unlocked.get(owner);
						if (!entry || !active(owner)) throw new Error("帳本登入已失效");
						if (database.read().data.sources.some(source => source.id === bank && source.status === "off")) throw new Error("來源已撤銷連線");
						const current = vault.credentials(entry.key);
						vault.store(entry.key, { ...current, [bank]: { ...current[bank], ...credentials } });
					},
					credentials: () => {
						const entry = unlocked.get(owner);
						return entry && active(owner) ? vault.credentials(entry.key)[bank] : undefined;
					}
				})
			})
		)?.data.runs[0];
		if (run) return { runId: run.id, result: run.result, count: run.count, detail: scope.source && run.result !== "完成" ? run.checks?.[0]?.detail : undefined };
	});
	app.post("/api/sync/jobs", (request, reply) => {
		const owner = hash(request.cookies[cookieName]!);
		const scope = syncJobBody.parse(request.body);
		if (!eligibleSources(scope).length) return reply.code(409).send({ error: unavailable(scope) });
		const job = jobs.start(owner, scope);
		return job ? reply.code(202).send(job) : reply.code(409).send({ error: "正在同步" });
	});
	app.get("/api/sync/jobs/:id", (request, reply) => {
		const { id } = jobParams.parse(request.params);
		return jobs.read(hash(request.cookies[cookieName]!), id) ?? reply.code(404).send({ error: "找不到這次同步" });
	});
	app.get("/api/sync/jobs/:id/challenges/:challenge/image", (request, reply) => {
		const { id, challenge } = challengeParams.parse(request.params);
		const image = jobs.image(hash(request.cookies[cookieName]!), id, challenge);
		if (!image) return reply.code(404).send({ error: "驗證圖片已失效" });
		return reply.type("image/png").send(image);
	});
	app.post("/api/sync/jobs/:id/challenges/:challenge", (request, reply) => {
		const { id, challenge } = challengeParams.parse(request.params);
		const answer = challengeBody.parse(request.body);
		const result = jobs.answer(hash(request.cookies[cookieName]!), id, challenge, answer?.code);
		if (result === "missing") return reply.code(409).send({ error: "這次驗證已失效" });
		if (result === "invalid") return reply.code(400).send({ error: "請確認驗證碼格式" });
		return reply.code(204).send();
	});
	app.post("/api/connector-result/:id", (request, reply) => {
		const bank = z.object({ id: bankId }).parse(request.params).id;
		if (walletSourceSchema.safeParse(bank).success) return reply.code(409).send({ error: "此錢包使用截圖或 MCP 匯入" });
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
			importWallet: (source, entries) => {
				const { imported, duplicates } = saveWallet(source, entries, "MCP 匯入");
				return { imported, duplicates };
			},
			sync: async () => (await sync("manual"))?.data.runs[0] ?? { error: syncing ? "正在同步" : "目前沒有已授權的同步來源" }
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
			if (syncing || !schedule.enabled || time !== schedule.time || !sources.some(item => item.status === "ready" && available(item.id)) || !database.claimSchedule(date)) return;
			void sync("scheduled").catch(() => {});
		}, 30_000);
	app.addHook("onClose", async () => {
		if (timer) clearInterval(timer);
		await jobs.close();
		for (const owner of unlocked.keys()) forget(owner);
		vault.close();
		database.close();
	});
	return app;
}
