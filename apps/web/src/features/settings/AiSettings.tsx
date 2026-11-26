import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { aiProviderSchema, modelCatalogSchema, type AiProvider } from "@em-money/core/ai";
import type { Workspace } from "@em-money/core/model";
import { Button, Field, type Notify, PanelTitle, Select } from "@/ui/components";

const labels: Record<string, string> = {
	none: "關閉",
	minimal: "最低",
	low: "低",
	medium: "中",
	high: "高",
	xhigh: "非常高",
	max: "最高",
	ultra: "極高"
};

async function loadModels(provider: AiProvider, signal: AbortSignal) {
	const response = await fetch(`/api/ai/models?provider=${provider}`, { signal });
	const result = await response.json().catch(() => null);
	if (!response.ok || !result) throw new Error(typeof result?.error === "string" ? result.error : "請從本機服務開啟設定以讀取模型清單");
	return modelCatalogSchema.parse(result).models;
}

export default function AiSettings({ config, save, notify }: { config: Workspace["ai"]; save: (config: NonNullable<Workspace["ai"]>) => boolean; notify: Notify }) {
	const [provider, setProvider] = useState<AiProvider>(config?.provider ?? "off");
	const [chosen, setChosen] = useState(config?.model ?? "");
	const [effort, setEffort] = useState(config?.effort ?? "");
	const catalog = useQuery({
		queryKey: ["model-catalog", provider],
		queryFn: ({ signal }) => loadModels(provider, signal),
		enabled: provider !== "off",
		staleTime: 5 * 60 * 1000,
		retry: false
	});
	const models = catalog.data ?? [];
	const model = models.find(item => item.id === chosen) ?? models.find(item => item.recommended) ?? models[0];
	const defaultEffort = model?.defaultEffort && model.efforts.includes(model.defaultEffort) ? model.defaultEffort : "";
	const selectedEffort = model?.efforts.includes(effort) ? effort : defaultEffort;
	const requiresCatalog = provider !== "off";
	return (
		<section className="panel">
			<PanelTitle>AI 設定</PanelTitle>
			<form
				className="panel-inner stack"
				onSubmit={event => {
					event.preventDefault();
					if (requiresCatalog && !model) return;
					const saved = save({
						provider,
						model: requiresCatalog ? (model?.id ?? "") : "",
						effort: requiresCatalog ? selectedEffort || undefined : undefined
					});
					notify(saved ? "已儲存 AI 設定" : "無法儲存 AI 設定");
				}}
			>
				<Field label="模型服務">
					<Select
						value={provider}
						onChange={event => {
							setProvider(aiProviderSchema.parse(event.target.value));
							setChosen("");
							setEffort("");
						}}
					>
						<option value="off">停用</option>
						<option value="codex">Codex CLI</option>
						<option value="openai">ChatGPT（OpenAI API）</option>
					</Select>
				</Field>
				<Field label="模型">
					<Select
						value={model?.id ?? ""}
						disabled={!requiresCatalog || !models.length}
						onChange={event => {
							setChosen(event.target.value);
							setEffort("");
						}}
					>
						{!models.length && <option value="">{requiresCatalog && catalog.isFetching ? "正在讀取模型…" : "—"}</option>}
						{models.map(item => (
							<option value={item.id} key={item.id}>
								{item.label}
							</option>
						))}
					</Select>
				</Field>
				<Field label="思考程度">
					<Select value={selectedEffort} disabled={!requiresCatalog || !model?.efforts.length} onChange={event => setEffort(event.target.value)}>
						{!defaultEffort && <option value="">模型預設</option>}
						{model?.efforts.map(option => (
							<option value={option} key={option}>
								{labels[option] ?? option}
								{option === defaultEffort ? "（預設）" : ""}
							</option>
						))}
					</Select>
				</Field>
				{requiresCatalog && catalog.isError && (
					<p className="form-error" role="alert">
						{catalog.error.message}
					</p>
				)}
				{requiresCatalog && catalog.isSuccess && !models.length && <p role="status">目前沒有可選的文字模型。</p>}
				<div className="form-actions">
					<Button disabled={!requiresCatalog || catalog.isFetching} onClick={() => void catalog.refetch()}>
						重新讀取模型
					</Button>
					<Button variant="primary" type="submit" disabled={requiresCatalog && !model}>
						儲存設定
					</Button>
				</div>
			</form>
		</section>
	);
}
