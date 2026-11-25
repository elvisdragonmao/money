import { Fragment, useState } from "react";
import { syncChecks, type Source, type Workspace } from "@/data/model";
import { Badge, Button, Checkbox, Field, type Notify, PageHead, PanelTitle, onRowToggle } from "@/ui/components";

type Props = {
	data: Workspace;
	update: (fn: (data: Workspace) => Workspace) => boolean;
	notify: Notify;
	sync: (id?: string) => void;
	syncing: boolean;
	connect?: (source: string, status: "off" | "auth") => Promise<string | undefined>;
};

export default function Sources({ data, update, notify, sync, syncing, connect }: Props) {
	const [open, setOpen] = useState<string>();
	const [authorization, setAuthorization] = useState<{ name: string; url: string }>();
	const [changing, setChanging] = useState(false);
	const [time, setTime] = useState(data.schedule.time);
	const [enabled, setEnabled] = useState(data.schedule.enabled);
	const sources = data.sources.filter(source => source.status !== "manual");
	const runs = data.runs.filter(run => !["等待匯入"].includes(run.result) && !run.source.includes("CSV"));
	async function toggleConnection(source: Source) {
		const revoked = source.status === "ready";
		if (connect) {
			setChanging(true);
			try {
				const url = await connect(source.id, revoked ? "off" : "auth");
				setAuthorization(url ? { name: source.name, url } : undefined);
				if (revoked) notify(`已停用 ${source.name} 同步`);
			} catch (error) {
				notify(error instanceof Error ? error.message : "無法更新資料來源");
			} finally {
				setChanging(false);
			}
			return;
		}
		update(current => ({
			...current,
			sources: current.sources.map(item => (item.id === source.id ? { ...item, status: revoked ? "off" : "ready" } : item))
		}));
		notify(revoked ? `已撤銷 ${source.name} 授權` : `已授權 ${source.name}`);
	}
	return (
		<>
			<PageHead title="資料同步">
				<Button variant="primary" onClick={() => sync()} disabled={syncing}>
					{syncing ? "同步中…" : "立即同步"}
				</Button>
			</PageHead>
			<div className="sync-grid">
				<section className="panel">
					<PanelTitle>資料來源</PanelTitle>
					{authorization && (
						<div className="panel-inner">
							<a className="btn control" href={authorization.url} target="_blank" rel="noreferrer">
								開啟 {authorization.name} 網銀
							</a>
						</div>
					)}
					<div className="overflow-x-auto">
						<table className="table table-sm data-table source-table">
							<thead>
								<tr>
									<th scope="col">機構</th>
									<th scope="col">狀態</th>
									<th scope="col">上次同步</th>
									<th scope="col" className="end-col">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{sources.map(source => (
									<tr key={source.id}>
										<td>
											<strong>{source.name}</strong>
										</td>
										<td>
											<Badge tone={source.status === "ready" ? "green" : "amber"}>{source.status === "ready" ? "已連線" : source.status === "auth" ? "待授權" : "未連線"}</Badge>
										</td>
										<td>{source.last ?? "—"}</td>
										<td>
											<div className="inline-actions">
												<Button aria-label={`同步 ${source.name}`} onClick={() => sync(source.id)} disabled={syncing || (connect ? source.status === "off" : source.status !== "ready")}>
													同步
												</Button>
												<Button aria-label={`${source.status === "ready" ? "撤銷" : "重新授權"} ${source.name}`} onClick={() => void toggleConnection(source)} disabled={changing}>
													{source.status === "ready" ? "撤銷" : "重新授權"}
												</Button>
											</div>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</section>
				<section className="panel inset-panel schedule-panel">
					<PanelTitle>每日排程</PanelTitle>
					<form
						onSubmit={event => {
							event.preventDefault();
							update(current => ({ ...current, schedule: { enabled, time } }));
							notify("已儲存排程");
						}}
					>
						<label className="check-label">
							<Checkbox checked={enabled} onChange={event => setEnabled(event.target.checked)} />
							啟用每日同步
						</label>
						<Field label="同步時間（台北）">
							<input className="input field-control" type="time" required value={time} disabled={!enabled} onChange={event => setTime(event.target.value)} />
						</Field>
						<Button type="submit" disabled={enabled === data.schedule.enabled && time === data.schedule.time}>
							儲存排程
						</Button>
					</form>
				</section>
			</div>
			<section className="panel later-panel">
				<PanelTitle>同步紀錄</PanelTitle>
				<div className="overflow-x-auto">
					<table className="table table-sm data-table">
						<thead>
							<tr>
								<th scope="col" className="sync-caret" />
								<th scope="col">時間（台北）</th>
								<th scope="col">來源</th>
								<th scope="col">結果</th>
								<th scope="col" className="numeric-col">
									新增
								</th>
							</tr>
						</thead>
						<tbody>
							{runs.map(run => (
								<Fragment key={run.id}>
									<tr className="clickable-row" onClick={event => onRowToggle(event, () => setOpen(open === run.id ? undefined : run.id))}>
										<td>
											<Button
												variant="quiet"
												className="sync-caret"
												aria-label={`展開 ${run.date} ${run.source}`}
												aria-expanded={open === run.id}
												aria-controls={`run-${run.id}`}
												onClick={event => {
													event.stopPropagation();
													setOpen(open === run.id ? undefined : run.id);
												}}
											>
												{open === run.id ? "▾" : "▸"}
											</Button>
										</td>
										<td>{run.date}</td>
										<td>{run.source}</td>
										<td>
											<Badge tone={run.result === "完成" ? "green" : "amber"}>{run.result}</Badge>
										</td>
										<td className="numeric-col">{run.count} 筆</td>
									</tr>
									{open === run.id && (
										<tr id={`run-${run.id}`} className="inline-row">
											<td colSpan={5}>
												<ul className="sync-checklist">
													{syncChecks(run, sources).map(item => (
														<li key={item.sourceId}>
															<strong>{item.name}</strong>
															<span>{item.detail}</span>
															<Badge tone={item.status === "error" ? "amber" : item.status === "done" ? "green" : "grey"}>
																{item.status === "done" ? "完成" : item.status === "error" ? "失敗" : "略過"}
															</Badge>
														</li>
													))}
												</ul>
											</td>
										</tr>
									)}
								</Fragment>
							))}
						</tbody>
					</table>
				</div>
			</section>
		</>
	);
}
