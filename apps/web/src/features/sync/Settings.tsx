import { PencilSimpleIcon, PlusIcon, SignOutIcon, TrashIcon } from "@phosphor-icons/react";
import { type FormEvent, useState } from "react";
import { categories, type Category, type Rule, type Workspace } from "@/data/model";
import { Badge, Button, Dialog, Empty, Field, PageHead, PanelTitle, Select } from "@/ui/components";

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
	const [editor, setEditor] = useState<Rule | "new">();
	const [remove, setRemove] = useState<Rule>();
	const [resetting, setResetting] = useState(false);
	const [error, setError] = useState("");
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		const rule = {
			id: !editor || editor === "new" ? crypto.randomUUID() : editor.id,
			keyword: String(fields.get("keyword")).trim(),
			name: String(fields.get("name")).trim(),
			category: fields.get("category") as Category
		};
		if (
			!rule.keyword ||
			!rule.name ||
			data.rules.some(
				item => item.id !== rule.id && item.keyword.toLowerCase() === rule.keyword.toLowerCase()
			)
		) {
			setError("請輸入商家名稱及未使用的關鍵字。");
			return;
		}
		saveRules(
			editor === "new" ? [...data.rules, rule] : data.rules.map(item => (item.id === rule.id ? rule : item))
		);
		setEditor(undefined);
	}
	const current = editor !== "new" ? editor : undefined;
	return (
		<>
			<PageHead title="設定" description="管理商家對照、登入狀態與示範資料。" />
			<section className="panel">
				<PanelTitle
					actions={
						<Button
							variant="primary"
							onClick={() => {
								setError("");
								setEditor("new");
							}}
						>
							<PlusIcon size={17} />
							新增規則
						</Button>
					}
				>
					商家對照
				</PanelTitle>
				<p className="settings-copy">後續匯入會依原始摘要的關鍵字建議商家名稱及分類。</p>
				{data.rules.length ? (
					<div className="table-scroll">
						<table className="table data-table general-table">
							<thead>
								<tr>
									<th scope="col">原始摘要關鍵字</th>
									<th scope="col">商家名稱</th>
									<th scope="col">建議分類</th>
									<th scope="col" className="end-col">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{data.rules.map(rule => (
									<tr key={rule.id}>
										<td className="muted">{rule.keyword}</td>
										<td>{rule.name}</td>
										<td>
											<Badge>{rule.category}</Badge>
										</td>
										<td className="end-col">
											<div className="inline-actions">
												<Button
													variant="icon"
													aria-label={`編輯 ${rule.name} 規則`}
													onClick={() => {
														setError("");
														setEditor(rule);
													}}
												>
													<PencilSimpleIcon size={17} />
												</Button>
												<Button
													variant="icon"
													aria-label={`刪除 ${rule.name} 規則`}
													onClick={() => setRemove(rule)}
												>
													<TrashIcon size={17} />
												</Button>
											</div>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				) : (
					<Empty text="目前沒有商家對照規則" />
				)}
			</section>
			<section className="panel inset-panel later-panel settings-panel">
				<PanelTitle>示範工作區</PanelTitle>
				<div>
					<span>
						<strong>登入狀態</strong>
						<p>以示範帳號登入</p>
					</span>
					<Button onClick={logout}>
						<SignOutIcon size={17} />
						登出
					</Button>
				</div>
				<div>
					<span>
						<strong>示範資料</strong>
						<p>將此瀏覽器的記錄與設定還原為初始狀態。</p>
					</span>
					<Button variant="danger" disabled={syncing} onClick={() => setResetting(true)}>
						重設示範資料
					</Button>
				</div>
			</section>
			{editor && (
				<Dialog title={current ? "編輯商家對照" : "新增商家對照"} close={() => setEditor(undefined)}>
					<form className="dialog-form" onSubmit={submit}>
						<Field label="原始摘要關鍵字">
							<input
								className="input field-control"
								name="keyword"
								required
								defaultValue={current?.keyword}
							/>
						</Field>
						<Field label="商家名稱">
							<input className="input field-control" name="name" required defaultValue={current?.name} />
						</Field>
						<Field label="建議分類">
							<Select name="category" defaultValue={current?.category ?? "其他"}>
								{categories.map(category => (
									<option key={category}>{category}</option>
								))}
							</Select>
						</Field>
						{error && (
							<p className="form-error" role="alert">
								{error}
							</p>
						)}
						<div className="form-actions">
							<Button variant="quiet" onClick={() => setEditor(undefined)}>
								取消
							</Button>
							<Button variant="primary" type="submit">
								儲存規則
							</Button>
						</div>
					</form>
				</Dialog>
			)}
			{remove && (
				<Dialog title="刪除商家對照？" close={() => setRemove(undefined)}>
					<div className="dialog-form">
						<p className="dialog-copy">
							將刪除「{remove.keyword}」對應「{remove.name}」的規則。
						</p>
						<div className="form-actions">
							<Button variant="quiet" onClick={() => setRemove(undefined)}>
								取消
							</Button>
							<Button
								variant="danger"
								onClick={() => {
									saveRules(data.rules.filter(item => item.id !== remove.id));
									setRemove(undefined);
								}}
							>
								刪除規則
							</Button>
						</div>
					</div>
				</Dialog>
			)}
			{resetting && (
				<Dialog title="重設示範資料？" close={() => setResetting(false)}>
					<div className="dialog-form">
						<p className="dialog-copy">此瀏覽器的交易修改、核對結果與設定會還原成初始示範資料。</p>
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
