import { ArrowRightIcon, PlugsConnectedIcon, SignOutIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { type Rule, type Workspace } from "@/data/model";
import RuleBook from "@/features/review/RuleBook";
import { Button, Dialog, PageHead, PanelTitle } from "@/ui/components";

export default function Settings({
	data,
	saveRules,
	reset,
	logout,
	syncing
}: {
	data: Workspace;
	saveRules: (rules: Rule[]) => void;
	reset: () => void;
	logout: () => void;
	syncing: boolean;
}) {
	const [resetting, setResetting] = useState(
		() => new URLSearchParams(location.hash.split("?")[1]).get("section") === "reset"
	);
	return (
		<>
			<PageHead title="設定">
				<Button onClick={logout}>
					<SignOutIcon size={17} />
					登出
				</Button>
			</PageHead>
			<div className="settings-links">
				<a className="panel settings-tile" href="#/mcp">
					<PlugsConnectedIcon size={21} />
					<strong>AI 助理連線（MCP）</strong>
					<ArrowRightIcon size={16} />
				</a>
				<a className="panel settings-tile" href="#/sync?view=ai">
					<strong>本機 AI 設定</strong>
					<ArrowRightIcon size={16} />
				</a>
			</div>
			<RuleBook data={data} save={saveRules} />
			<section className="panel inset-panel later-panel settings-panel">
				<PanelTitle>帳本管理</PanelTitle>
				<div>
					<span>
						<strong>帳本資料</strong>
					</span>
					<Button variant="danger" disabled={syncing} onClick={() => setResetting(true)}>
						重設帳本
					</Button>
				</div>
			</section>
			{resetting && (
				<Dialog title="重設帳本？" close={() => setResetting(false)}>
					<div className="dialog-form">
						<p className="dialog-copy">交易修改、核對結果與帳本設定會還原到初始狀態。</p>
						<div className="form-actions">
							<Button variant="quiet" onClick={() => setResetting(false)}>
								取消
							</Button>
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
