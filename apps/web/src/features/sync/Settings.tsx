import { useState } from "react";
import type { Workspace } from "@/data/model";
import McpSettings from "@/features/sync/McpSettings";
import { Button, Dialog, Field, type Notify, PageHead, PanelTitle, Select } from "@/ui/components";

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
	logout: () => void;
	syncing: boolean;
}) {
	const [resetting, setResetting] = useState(false);
	const [provider, setProvider] = useState(data.ai?.provider ?? "off");
	const [model, setModel] = useState(data.ai?.model ?? "");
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
							<Select value={provider} onChange={event => setProvider(event.target.value as typeof provider)}>
								<option value="off">停用</option>
								<option value="ollama">Ollama</option>
								<option value="lmstudio">LM Studio</option>
							</Select>
						</Field>
						<Field label="模型名稱">
							<input
								className="input field-control"
								value={model}
								onChange={event => setModel(event.target.value)}
								disabled={provider === "off"}
								required={provider !== "off"}
							/>
						</Field>
						<Button variant="primary" type="submit">
							儲存設定
						</Button>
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
