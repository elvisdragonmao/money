import { useState } from "react";
import type { Workspace } from "@em-money/core/model";
import AiSettings from "@/features/settings/AiSettings";
import CategorySettings from "@/features/settings/CategorySettings";
import McpSettings from "@/features/settings/McpSettings";
import { Button, Dialog, type Notify, PageHead, PanelTitle } from "@/ui/components";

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
	reset?: () => void;
	syncing: boolean;
}) {
	const [resetting, setResetting] = useState(false);
	const [resetVersion, setResetVersion] = useState(0);
	return (
		<>
			<PageHead title="設定" />
			<div className="settings-grid">
				<McpSettings key={resetVersion} config={data.mcp} notify={notify} save={mcp => update(current => ({ ...current, mcp }))} />
				<AiSettings key={resetVersion} config={data.ai} notify={notify} save={ai => update(current => ({ ...current, ai }))} />
			</div>
			<CategorySettings data={data} update={update} notify={notify} />
			{reset && (
				<section className="panel inset-panel later-panel settings-panel">
					<PanelTitle>帳本管理</PanelTitle>
					<Button variant="danger" disabled={syncing} onClick={() => setResetting(true)}>
						重設帳本
					</Button>
				</section>
			)}
			{reset && resetting && (
				<Dialog title="重設帳本？" close={() => setResetting(false)}>
					<div className="dialog-form">
						<p>交易修改、核對結果與帳本設定會還原到初始狀態。</p>
						<div className="form-actions">
							<Button onClick={() => setResetting(false)}>取消</Button>
							<Button
								variant="danger"
								onClick={() => {
									reset();
									setResetVersion(version => version + 1);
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
