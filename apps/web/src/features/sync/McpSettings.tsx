import { ArrowLeftIcon, CheckIcon, CopyIcon, PlugsConnectedIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { assetSummary, money, type Workspace } from "@/data/model";
import { Badge, Button, Checkbox, Field, type Notify, PageHead, PanelTitle } from "@/ui/components";

type Config = NonNullable<Workspace["mcp"]>;
const clients = ["Hermes", "Codex", "Claude Code", "ChatGPT"];
const permissions = {
	read: "查詢資產與交易",
	record: "新增記錄",
	review: "更新分類與核對",
	sync: "啟動同步"
} as const;
type Permission = keyof typeof permissions;
function defaultConfig(): Config {
	return {
		url: "",
		enabled: false,
		clients: clients.map(name => ({ name, enabled: false, permissions: ["read"] }))
	};
}

export default function McpSettings({
	data,
	save,
	notify
}: {
	data: Workspace;
	save: (config: Config) => void;
	notify: Notify;
}) {
	const [config, setConfig] = useState(data.mcp ?? defaultConfig);
	const [tab, setTab] = useState(clients[0]);
	const [error, setError] = useState("");
	const [result, setResult] = useState("");
	const client = config.clients.find(item => item.name === tab)!;
	const saved = data.mcp?.clients.find(item => item.name === tab);
	function changeClient(next: typeof client) {
		setConfig({ ...config, clients: config.clients.map(item => (item.name === tab ? next : item)) });
		setResult("");
	}
	function toggle(permission: Permission) {
		changeClient({
			...client,
			permissions: client.permissions.includes(permission)
				? client.permissions.filter(key => key !== permission)
				: [...client.permissions, permission]
		});
	}
	const target = config.url.trim();
	const shell = "'" + target.replaceAll("'", "'\"'\"'") + "'";
	const spec =
		tab === "Codex"
			? `codex mcp add em-money --url ${shell}`
			: tab === "Claude Code"
				? `claude mcp add --transport http em-money ${shell}`
				: JSON.stringify({ name: "em-money", url: target, transport: "streamable-http" }, null, 2);
	async function copy(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			notify("已複製");
		} catch {
			notify("無法使用剪貼簿，請選取文字複製");
		}
	}
	return (
		<>
			<PageHead title="AI 助理連線">
				<a className="btn control" href="#/settings">
					<ArrowLeftIcon size={16} />
					設定
				</a>
			</PageHead>
			<div className="sync-grid">
				<section className="panel">
					<PanelTitle
						actions={
							<Badge tone={data.mcp?.enabled ? "green" : "grey"}>
								{data.mcp?.enabled ? "已啟用" : "未啟用"}
							</Badge>
						}
					>
						MCP 伺服器
					</PanelTitle>
					<form
						className="panel-inner stack"
						onSubmit={event => {
							event.preventDefault();
							try {
								if (target) {
									const url = new URL(target);
									if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
										throw new Error();
								}
								if (config.enabled && !target) {
									setError("請填寫 MCP 伺服器網址。");
									return;
								}
								if (config.enabled && config.clients.some(item => item.enabled && !item.permissions.length)) {
									setError("請選擇至少一項權限。");
									return;
								}
							} catch {
								setError("請輸入有效的 HTTP 或 HTTPS 網址。");
								return;
							}
							save({ ...config, url: target });
							setError("");
						}}
					>
						<label className="check-label">
							<Checkbox
								checked={config.enabled}
								onChange={event => setConfig({ ...config, enabled: event.target.checked })}
							/>
							啟用 MCP
						</label>
						<Field label="伺服器網址">
							<input
								className="input field-control"
								type="url"
								value={config.url}
								onChange={event => setConfig({ ...config, url: event.target.value })}
								placeholder="https://你的網域/mcp"
							/>
						</Field>
						<div className="segmented mcp-tabs" aria-label="助理">
							{clients.map(name => (
								<button
									type="button"
									aria-pressed={name === tab}
									key={name}
									onClick={() => {
										setTab(name);
										setResult("");
									}}
								>
									{name}
								</button>
							))}
						</div>
						<label className="check-label">
							<Checkbox
								checked={client.enabled}
								onChange={event => changeClient({ ...client, enabled: event.target.checked })}
							/>
							啟用 {tab}
						</label>
						<fieldset className="mcp-permissions">
							<legend>授權項目</legend>
							{(Object.entries(permissions) as [Permission, string][]).map(([key, label]) => (
								<label className="check-label" key={key}>
									<Checkbox checked={client.permissions.includes(key)} onChange={() => toggle(key)} />
									{label}
								</label>
							))}
						</fieldset>
						{error && (
							<p className="form-error" role="alert">
								{error}
							</p>
						)}
						<div className="form-actions">
							{saved?.enabled && (
								<Button
									variant="danger"
									onClick={() => {
										const next = {
											...data.mcp!,
											clients: data.mcp!.clients.map(item =>
												item.name === tab ? { ...item, enabled: false } : item
											)
										};
										setConfig(next);
										save(next);
									}}
								>
									撤銷 {tab}
								</Button>
							)}
							<Button variant="primary" type="submit">
								儲存設定
							</Button>
						</div>
					</form>
				</section>
				<section className="panel">
					<PanelTitle actions={<PlugsConnectedIcon size={19} />}>{tab} 連線設定</PanelTitle>
					<div className="panel-inner stack">
						{target && <pre className="connection-code">{spec}</pre>}
						<Button onClick={() => copy(target)} disabled={!target}>
							<CopyIcon size={16} />
							複製網址
						</Button>
						<Button onClick={() => copy(spec)} disabled={!target}>
							<CopyIcon size={16} />
							複製設定
						</Button>
						<Button
							onClick={() =>
								setResult(`淨資產 ${money(assetSummary(data).net)} · ${data.transactions.length} 筆記錄`)
							}
							disabled={!data.mcp?.enabled || !saved?.enabled || !saved.permissions.includes("read")}
						>
							<CheckIcon size={16} />
							預覽查詢結果
						</Button>
						{result && <output aria-live="polite">{result}</output>}
					</div>
				</section>
			</div>
		</>
	);
}
