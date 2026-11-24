import { useState } from "react";
import { applyRule, DEMO_DAY, getPayment, type Workspace } from "@/data/model";
import McpSettings from "@/features/sync/McpSettings";
import { Button, Dialog, Field, type Notify, PageHead, PanelTitle, Select } from "@/ui/components";

const models = {
	off: [],
	ollama: ["qwen2.5:7b", "llama3.2"],
	lmstudio: ["qwen2.5-7b-instruct", "gemma-3-4b-it"]
};

export default function Settings({
	data,
	update,
	notify,
	reset,
	syncing
}: {
	data: Workspace;
	update: (fn: (data: Workspace) => Workspace) => boolean;
	notify: Notify;
	reset: () => void;
	syncing: boolean;
}) {
	const [resetting, setResetting] = useState(false);
	const [provider, setProvider] = useState(data.ai?.provider ?? "off");
	const [model, setModel] = useState(data.ai?.model ?? "");
	const [options, setOptions] = useState<string[]>([]);
	const [raw, setRaw] = useState("");
	const [result, setResult] = useState("");
	function testRecognition() {
		const row = applyRule(
			{
				id: "",
				name: raw,
				raw,
				account: "cube",
				date: DEMO_DAY,
				status: "pending",
				kind: "expense",
				amount: 0
			},
			data.rules
		);
		setResult(
			`${row.name} · ${row.category ?? "未分類"} · ${getPayment(row, data.accounts, data.rules).channel}`
		);
	}
	return (
		<>
			<PageHead title="設定" />
			<div className="settings-grid">
				<McpSettings
					data={data}
					notify={notify}
					save={mcp => {
						update(current => ({ ...current, mcp }));
					}}
				/>
				<section className="panel">
					<PanelTitle>AI 設定</PanelTitle>
					<form
						className="panel-inner stack"
						onSubmit={event => {
							event.preventDefault();
							const saved = update(current => ({
								...current,
								ai: { provider, model: provider === "off" ? "" : model.trim() }
							}));
							notify(saved ? "已儲存 AI 設定" : "未能儲存 AI 設定");
						}}
					>
						<Field label="模型服務">
							<Select
								value={provider}
								onChange={event => {
									setProvider(event.target.value as typeof provider);
									setOptions([]);
									setResult("");
								}}
							>
								<option value="off">停用</option>
								<option value="ollama">Ollama</option>
								<option value="lmstudio">LM Studio</option>
							</Select>
						</Field>
						<Field label="模型名稱">
							<input
								className="input field-control"
								value={model}
								list="local-model-options"
								onChange={event => setModel(event.target.value)}
								disabled={provider === "off"}
								required={provider !== "off"}
							/>
						</Field>
						<datalist id="local-model-options">
							{options.map(item => (
								<option value={item} key={item} />
							))}
						</datalist>
						<div className="form-actions">
							<Button disabled={provider === "off"} onClick={() => setOptions(models[provider])}>
								讀取模型清單
							</Button>
							<Button variant="primary" type="submit">
								儲存設定
							</Button>
						</div>
						<Field label="測試交易摘要">
							<input
								className="input field-control"
								value={raw}
								onChange={event => {
									setRaw(event.target.value);
									setResult("");
								}}
							/>
						</Field>
						<Button disabled={provider === "off" || !model.trim() || !raw.trim()} onClick={testRecognition}>
							測試模型
						</Button>
						{result && <output aria-live="polite">{result}</output>}
					</form>
				</section>
			</div>
			<section className="panel inset-panel later-panel settings-panel">
				<PanelTitle>帳本管理</PanelTitle>
				<Button variant="danger" disabled={syncing} onClick={() => setResetting(true)}>
					重設帳本
				</Button>
			</section>
			{resetting && (
				<Dialog title="重設帳本？" close={() => setResetting(false)}>
					<div className="dialog-form">
						<p>交易修改、核對結果與帳本設定會還原到初始狀態。</p>
						<div className="form-actions">
							<Button onClick={() => setResetting(false)}>取消</Button>
							<Button
								variant="danger"
								onClick={() => {
									reset();
									setProvider("off");
									setModel("");
									setOptions([]);
									setResult("");
									setResetting(false);
								}}
							>
								確認重設
							</Button>
						</div>
					</div>
				</Dialog>
			)}
		</>
	);
}
