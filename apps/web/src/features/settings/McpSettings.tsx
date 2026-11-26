import { useState } from "react";
import { mcpPermissionSchema, type Workspace } from "@em-money/core/model";
import { Badge, Button, Checkbox, Field, type Notify, PanelTitle } from "@/ui/components";

type Config = NonNullable<Workspace["mcp"]>;
const permissions = {
	read: "查詢資產與交易",
	record: "新增記錄與匯入錢包交易",
	review: "更新分類與核對",
	sync: "啟動同步"
};
type Permission = keyof typeof permissions;
const defaultUrl = import.meta.env.VITE_MCP_URL || "http://localhost:4317/mcp";

function initialPermissions(config?: Config): Permission[] {
	if (config?.permissions) return config.permissions;
	if (!config?.clients?.length) return ["read"];
	return mcpPermissionSchema.options.filter(key => config.clients?.every(client => client.enabled && client.permissions.includes(key)));
}

export default function McpSettings({ config, save, notify }: { config?: Config; save: (config: Config) => boolean; notify: Notify }) {
	const baseline = initialPermissions(config);
	const [active, setActive] = useState(baseline);
	const url = config?.url || defaultUrl;
	const changed = mcpPermissionSchema.options.some(key => baseline.includes(key) !== active.includes(key));
	return (
		<section className="panel">
			<PanelTitle actions={<Badge tone="green">已啟用</Badge>}>MCP</PanelTitle>
			<form
				className="panel-inner stack"
				onSubmit={event => {
					event.preventDefault();
					const saved = save({ url, enabled: true, permissions: active });
					notify(saved ? "已儲存 MCP 權限" : "無法儲存 MCP 權限");
				}}
			>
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
				<fieldset className="fieldset mcp-permissions">
					<legend className="fieldset-legend">授權項目</legend>
					{mcpPermissionSchema.options.map(key => (
						<label className="check-label" key={key}>
							<Checkbox
								checked={active.includes(key)}
								onChange={event => {
									const enabled = event.target.checked;
									setActive(previous => (enabled ? [...previous, key] : previous.filter(item => item !== key)));
								}}
							/>
							<span>{permissions[key]}</span>
						</label>
					))}
				</fieldset>
				<div className="form-actions">
					<Button variant="primary" type="submit" disabled={!!config?.permissions && !changed}>
						儲存權限
					</Button>
				</div>
			</form>
		</section>
	);
}
