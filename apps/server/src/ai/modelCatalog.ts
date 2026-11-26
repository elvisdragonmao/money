import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { Model } from "@em-money/core/ai";

const accountResult = z.object({ account: z.unknown(), requiresOpenaiAuth: z.boolean() });
const codexPage = z.object({
	data: z.array(
		z.object({
			id: z.string(),
			displayName: z.string(),
			hidden: z.boolean().optional(),
			inputModalities: z.array(z.string()).optional(),
			supportedReasoningEfforts: z.array(z.object({ reasoningEffort: z.string() })).default([]),
			defaultReasoningEffort: z.string().nullish(),
			isDefault: z.boolean().optional()
		})
	),
	nextCursor: z.string().nullish()
});
const rpcMessage = z.object({ id: z.number(), result: z.unknown().optional(), error: z.unknown().optional() });
const apiCatalog = z.object({ data: z.array(z.object({ id: z.string(), shutdown_date: z.string().nullish() })) });
const requestTimeout = 12_000;

function codexCatalog() {
	return new Promise<Model[]>((resolve, reject) => {
		const child = spawn("codex", ["app-server", "--listen", "stdio://"], {
			stdio: ["pipe", "pipe", "ignore"],
			env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("EM_MONEY_")))
		});
		const lines = createInterface({ input: child.stdout });
		const models: Model[] = [];
		const cursors = new Set<string>();
		const timeout = setTimeout(() => finish(new Error("讀取 Codex 模型清單逾時")), requestTimeout);
		let finished = false;

		function finish(error?: Error) {
			if (finished) return;
			finished = true;
			clearTimeout(timeout);
			lines.close();
			child.kill();
			if (error) reject(error);
			else resolve(models);
		}
		function send(method: string, id?: number, params?: object) {
			child.stdin.write(JSON.stringify({ method, id, params }) + "\n");
		}
		function list(cursor?: string) {
			send("model/list", 3, { includeHidden: false, limit: 100, cursor });
		}

		child.on("error", (error: NodeJS.ErrnoException) => finish(new Error(error.code === "ENOENT" ? "找不到 Codex CLI，請安裝後再試" : "無法啟動 Codex CLI")));
		child.stdin.on("error", () => finish(new Error("與 Codex CLI 的連線已中斷")));
		child.on("close", () => finish(new Error("Codex CLI 在讀取完成前已結束")));
		lines.on("line", line => {
			try {
				const parsed = rpcMessage.safeParse(JSON.parse(line));
				if (!parsed.success) return;
				const { id, result, error } = parsed.data;
				if (error && [1, 2, 3].includes(id)) return finish(new Error("Codex 無法提供模型清單，請檢查 CLI 設定與登入狀態"));
				switch (id) {
					case 1:
						send("initialized");
						send("account/read", 2, { refreshToken: false });
						break;
					case 2: {
						const account = accountResult.parse(result);
						if (account.requiresOpenaiAuth && !account.account) return finish(new Error("請先在本機執行 codex login"));
						list();
						break;
					}
					case 3: {
						const page = codexPage.parse(result);
						for (const model of page.data) {
							if (model.hidden || (model.inputModalities && !model.inputModalities.includes("text"))) continue;
							models.push({
								id: model.id,
								label: model.displayName,
								efforts: model.supportedReasoningEfforts.map(item => item.reasoningEffort),
								defaultEffort: model.defaultReasoningEffort ?? undefined,
								recommended: model.isDefault
							});
						}
						if (!page.nextCursor) return finish();
						if (cursors.has(page.nextCursor)) return finish(new Error("Codex 傳回重複的模型清單分頁"));
						cursors.add(page.nextCursor);
						list(page.nextCursor);
						break;
					}
				}
			} catch {
				finish(new Error("Codex 傳回的模型清單格式不支援"));
			}
		});
		send("initialize", 1, { clientInfo: { name: "em-money", version: "0.1.0" } });
	});
}

// /v1/models exposes availability but no reasoning capabilities.
const standard = ["low", "medium", "high", "xhigh", "max"];
const withNone = ["none", ...standard];
const reasoningByModel = new Map([
	["gpt-6.2-astra", standard],
	["gpt-6.2-sol", standard],
	["gpt-6.1-terra", withNone],
	["gpt-6-luna", withNone],
	["gpt-6-astra", standard],
	["gpt-6.1-sol", standard],
	["gpt-6-sol", withNone]
]);

async function openAiCatalog(): Promise<Model[]> {
	const key = process.env.OPENAI_API_KEY;
	if (!key) throw new Error("請在啟動服務時設定 OPENAI_API_KEY");
	const response = await fetch("https://api.openai.com/v1/models", {
		headers: { Authorization: `Bearer ${key}` },
		signal: AbortSignal.timeout(requestTimeout)
	}).catch(() => null);
	if (!response) throw new Error("無法連線至 OpenAI API");
	if (response.status === 401 || response.status === 403) throw new Error("OpenAI API 金鑰無效或沒有讀取模型的權限");
	if (!response.ok) throw new Error("OpenAI API 暫時無法提供模型清單");
	const { data } = apiCatalog.parse(await response.json());
	const today = new Date().toISOString().slice(0, 10);
	return data
		.filter(
			({ id, shutdown_date }) => /^(gpt-|o[1-9](?:-|$))/.test(id) && !/-(audio|realtime|transcribe|tts|search|image|video|diarize|live)(?:-|$)/.test(id) && (!shutdown_date || shutdown_date > today)
		)
		.map(({ id }) => {
			const family = id.replace(/-\d{4}-\d{2}-\d{2}$/, "");
			const efforts = reasoningByModel.get(family) ?? [];
			return { id, label: id, efforts, recommended: id === "gpt-6.2-sol" };
		})
		.sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended) || Number(!!b.efforts.length) - Number(!!a.efforts.length) || b.id.localeCompare(a.id, "en", { numeric: true }));
}

export const loadModelCatalog = (provider: "codex" | "openai") => (provider === "codex" ? codexCatalog() : openAiCatalog());
