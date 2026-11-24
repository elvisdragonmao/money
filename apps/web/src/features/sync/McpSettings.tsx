import { useEffect, useState } from "react";
import type { Workspace } from "@/data/model";
import { Badge, Button, Checkbox, Field, type Notify, PanelTitle, Select } from "@/ui/components";

type Config = NonNullable<Workspace["mcp"]>;
const clients = ["Hermes", "Codex", "Claude Code", "ChatGPT"];
const permissions = {
	read: "查詢資產與交易",
	record: "新增記錄",
	review: "更新分類與核對",
	sync: "啟動同步"
} as const;
type Permission = keyof typeof permissions;
const url = import.meta.env.VITE_MCP_URL || "http://localhost:4317/mcp";

export default function McpSettings({
	data,
	save,
	notify
}: {
	data: Workspace;
	save: (config: Config) => void;
	notify: Notify;
}) {
	const [selected, select] = useState(clients[0]);
	const [saved, setSaved] = useState(data.mcp?.clients ?? []);
	useEffect(() => {
		setSaved(data.mcp?.clients ?? []);
	}, [data.mcp]);
	const permissionsFor = (name: string): Permission[] =>
		saved.find(item => item.name === name)?.permissions ?? ["read"];
	const active = permissionsFor(selected);
	function toggle(key: Permission) {
		const next = clients.map(name => ({
			name,
			enabled: true,
			permissions:
				name === selected
					? active.includes(key)
						? active.filter(item => item !== key)
						: [...active, key]
					: permissionsFor(name)
		}));
		setSaved(next);
		save({ url, enabled: true, clients: next });
	}
	return (
		<section className="panel">
			<PanelTitle actions={<Badge tone="green">已啟用</Badge>}>MCP</PanelTitle>
			<div className="panel-inner stack">
				<Field label="本機網址">
					<input className="input field-control" value={url} readOnly />
				</Field>
				<Button
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(url);
							notify("已複製網址");
						} catch {
							notify("請選取網址手動複製");
						}
					}}
				>
					複製網址
				</Button>
				<Field label="助理">
					<Select value={selected} onChange={event => select(event.target.value)}>
						{clients.map(name => (
							<option key={name}>{name}</option>
						))}
					</Select>
				</Field>
				<fieldset className="fieldset mcp-permissions">
					<legend className="fieldset-legend">授權項目</legend>
					{(Object.entries(permissions) as [Permission, string][]).map(([key, label]) => (
						<label className="check-label" key={key}>
							<Checkbox checked={active.includes(key)} onChange={() => toggle(key)} />
							{label}
						</label>
					))}
				</fieldset>
			</div>
		</section>
	);
}
