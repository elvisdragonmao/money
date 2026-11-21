import { InputError } from "./statements.mjs";

const providers = {
	ollama: { base: "http://127.0.0.1:11434", models: "/api/tags", chat: "/api/chat" },
	lmstudio: { base: "http://127.0.0.1:1234", models: "/v1/models", chat: "/v1/chat/completions" }
};

async function call(provider, kind, body) {
	if (!Object.hasOwn(providers, provider)) throw new InputError("請選擇 Ollama 或 LM Studio。");
	const configuration = providers[provider];
	try {
		const response = await fetch(configuration.base + configuration[kind], {
			method: body ? "POST" : "GET",
			headers: body ? { "Content-Type": "application/json" } : undefined,
			body: body ? JSON.stringify(body) : undefined,
			redirect: "error",
			signal: AbortSignal.timeout(kind === "chat" ? 45000 : 4000)
		});
		if (!response.ok) throw new Error("service unavailable");
		return await response.json();
	} catch {
		throw new InputError("本機模型服務未回應。請啟動服務，或確認選定的模型可以使用。");
	}
}

export async function listModels(provider) {
	const response = await call(provider, "models");
	const entries = provider === "ollama" ? response?.models : response?.data;
	if (!Array.isArray(entries)) throw new InputError("模型服務回傳了無法辨識的模型清單。");
	return [...new Set(entries.map(item => (provider === "ollama" ? item?.name : item?.id)).filter(id => typeof id === "string" && id && id.length <= 200))];
}

export async function testModel(provider, model) {
	if (typeof model !== "string" || !(await listModels(provider)).includes(model)) throw new InputError("請從本機模型清單選擇一個模型。");
	const messages = [{ role: "user", content: "這是本機記帳助理的連線測試。請用一個詞分類這筆虛構消費：午餐便當。" }];
	const request = provider === "ollama" ? { model, messages, stream: false, options: { num_predict: 24 } } : { model, messages, stream: false, max_tokens: 64 };
	const response = await call(provider, "chat", request);
	const output = provider === "ollama" ? response?.message?.content : response?.choices?.[0]?.message?.content;
	if (typeof output !== "string" || !output.trim()) throw new InputError("模型回應沒有文字內容。");
	return output.trim().slice(0, 200);
}
