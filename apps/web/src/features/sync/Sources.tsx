import InstitutionMark from "@/ui/InstitutionMark";
import { QuestionIcon } from "@phosphor-icons/react";
import { Fragment, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { syncChecks, type Source, type Workspace } from "@em-money/core/model";
import { cathayQueryRanges, type SyncRange } from "@em-money/core/syncRange";
import type { SyncJob, SyncMethods } from "@em-money/core/syncJob";
import { walletSourceSchema, type WalletSource } from "@em-money/core/walletImports";
import { ipassMoneySource, sourceDetails } from "@/features/sync/sourceCatalog";
import { SyncSourceLog } from "@/features/sync/SyncTimeline";
import WalletScreenshotDialog, { type UploadWalletScreenshots } from "@/features/sync/WalletScreenshotDialog";
import { Badge, Button, Checkbox, Field, type Notify, PageHead, PanelTitle, Select, onRowToggle } from "@/ui/components";

type Props = {
	data: Workspace;
	update: (fn: (data: Workspace) => Workspace) => boolean;
	notify: Notify;
	sync: (id?: string | string[], authorize?: boolean, range?: SyncRange) => void;
	syncing: boolean;
	job?: SyncJob;
	methods: SyncMethods;
	uploadWallet?: UploadWalletScreenshots;
	connect?: (source: string, status: "off" | "auth") => Promise<string | undefined>;
};

const methodNames = { mcp: "官方 MCP", browser: "瀏覽器自動讀取", report: "瀏覽器下載官方報表", api: "公開 API", external: "外部同步程式", screenshot: "截圖辨識與 MCP 匯入" };
const methodNotes = {
	mcp: "透過官方 MCP 查詢授權帳戶的交易紀錄。",
	browser: "目前讀取網銀顯示的查詢結果。",
	report: "同步範圍以取得的報表為準。",
	api: "",
	external: "目前由已設定的外部程式提供明細，實際範圍取決於該程式。",
	screenshot: "可上傳多張交易截圖，由設定中的 AI 模型辨識。也可手動記錄，或透過 MCP 匯入整理好的交易。"
};

function SourceHelp({ source, method }: { source: Source; method?: keyof typeof methodNames }) {
	const id = useId();
	const [position, setPosition] = useState<{ left: number; top: number; above: boolean }>();
	const details = sourceDetails[source.id];
	const visible = !!position;
	useEffect(() => {
		if (!visible) return;
		const close = () => setPosition(undefined);
		const dismiss = (event: KeyboardEvent) => {
			if (event.key === "Escape") close();
		};
		window.addEventListener("resize", close);
		window.addEventListener("scroll", close, true);
		window.addEventListener("keydown", dismiss);
		return () => {
			window.removeEventListener("resize", close);
			window.removeEventListener("scroll", close, true);
			window.removeEventListener("keydown", dismiss);
		};
	}, [visible]);
	function show(trigger: HTMLButtonElement) {
		const rect = trigger.getBoundingClientRect();
		const maxLeft = Math.max(12, document.documentElement.clientWidth - 292);
		const above = window.innerHeight - rect.bottom < 185 && rect.top > 185;
		setPosition({ left: Math.min(maxLeft, Math.max(12, rect.left)), top: above ? rect.top : rect.bottom, above });
	}
	return (
		<>
			<button
				type="button"
				className="btn btn-ghost btn-circle btn-xs source-help"
				aria-label={`${source.name}同步說明`}
				aria-describedby={id}
				onPointerEnter={event => {
					if (event.pointerType === "mouse") show(event.currentTarget);
				}}
				onPointerLeave={event => {
					if (event.currentTarget !== document.activeElement) setPosition(undefined);
				}}
				onFocus={event => show(event.currentTarget)}
				onBlur={() => setPosition(undefined)}
				onClick={event => show(event.currentTarget)}
			>
				<QuestionIcon size={16} aria-hidden="true" />
			</button>
			{createPortal(
				<div
					className={position ? `source-help-popover tooltip tooltip-open tooltip-start ${position.above ? "tooltip-top" : "tooltip-bottom"}` : "sr-only"}
					style={position && { left: position.left, top: position.top }}
				>
					<div
						id={id}
						role="tooltip"
						className={position ? "tooltip-content" : undefined}
						style={
							position && {
								width: "min(280px, calc(100vw - 24px))",
								padding: "9px 12px",
								background: "var(--color-neutral)",
								color: "var(--color-neutral-content)",
								textAlign: "start",
								lineHeight: 1.45,
								borderRadius: "var(--radius-field)"
							}
						}
					>
						<strong>{method ? methodNames[method] : "未接入"}</strong>
						<p>{method === "external" || method === "screenshot" ? methodNotes[method] : [details?.input, method && methodNotes[method]].filter(Boolean).join(" ") || "此來源目前沒有同步程式。"}</p>
						{details?.range && <p>{details.range}</p>}
					</div>
				</div>,
				document.body
			)}
		</>
	);
}

export default function Sources({ data, update, notify, sync, syncing, job, connect, methods, uploadWallet }: Props) {
	const [open, setOpen] = useState<string>();
	const [uploading, setUploading] = useState<WalletSource>();
	const [changing, setChanging] = useState(false);
	const [rangeMode, setRangeMode] = useState<SyncRange["mode"]>(
		["cathay", "chinatrust", "line", "taishin", "post", "wise", "etherfi", "polymarket"].some(id => methods[id] && !data.accounts.some(account => account.source === id)) ? "all" : "month"
	);
	const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
	const [start, setStart] = useState(today.slice(0, 8) + "01");
	const [end, setEnd] = useState(today);
	const range: SyncRange = rangeMode === "custom" ? { mode: "custom", start, end } : { mode: rangeMode };
	let rangeError = "";
	try {
		cathayQueryRanges(range);
	} catch {
		rangeError = "請選擇 2019/01/01 至今天的有效日期範圍";
	}

	const [time, setTime] = useState(data.schedule.time);
	const [enabled, setEnabled] = useState(data.schedule.enabled);
	const sources = data.sources.filter(source => source.status !== "manual");
	if (!sources.some(source => source.id === ipassMoneySource.id)) sources.push(ipassMoneySource);
	const retrySources = sources.filter(source => methods[source.id] && source.status === "auth").map(source => source.id);
	const canSync = sources.some(source => methods[source.id] && source.status === "ready");
	const runs = data.runs.filter(run => !["等待匯入"].includes(run.result) && !run.source.includes("CSV"));
	const finished = job?.status === "done" ? runs.find(run => run.id === job.runId) : undefined;
	async function toggleConnection(source: Source) {
		const revoked = source.status === "ready";
		if (connect) {
			if (!revoked) {
				sync(source.id, true, ["cathay", "chinatrust", "line", "taishin", "post", "wise", "etherfi", "polymarket"].includes(source.id) ? range : undefined);
				return;
			}
			setChanging(true);
			try {
				await connect(source.id, "off");
				notify(`已停用 ${source.name} 同步`);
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
				{retrySources.length > 0 && (
					<Button onClick={() => sync(retrySources, true, range)} disabled={syncing || changing || !!rangeError}>
						重試待授權來源
					</Button>
				)}
				<Button variant="primary" onClick={() => sync(undefined, false, range)} disabled={syncing || changing || !canSync || !!rangeError}>
					{syncing ? "同步中…" : "立即同步"}
				</Button>
			</PageHead>
			{job && job.trace.length > 0 && (
				<section className="panel sync-progress-panel" aria-label="同步進度">
					<PanelTitle actions={job.status === "done" && <Badge tone={job.result === "完成" ? "green" : "amber"}>{job.result}</Badge>}>
						{job.status === "running" ? "同步進度" : job.status === "failed" ? "同步未完成" : "本次同步"}
					</PanelTitle>
					<div className="sync-live-logs">
						{job.trace.map(({ source, events }) => {
							const check = finished?.checks?.find(item => item.sourceId === source);
							const last = events.at(-1)?.step;
							const status = last === "commit" ? "done" : last === "skipped" ? "skipped" : last === "failed" || job.status === "failed" ? "error" : undefined;
							return (
								<SyncSourceLog key={source} name={sources.find(item => item.id === source)?.name ?? source} events={events} status={status} detail={check?.detail} expanded={job.trace.length === 1} />
							);
						})}
					</div>
				</section>
			)}
			<div className="sync-grid">
				<section className="panel">
					<PanelTitle>資料來源</PanelTitle>
					{(methods.cathay || methods.chinatrust || methods.line || methods.taishin || methods.post || methods.wise || methods.etherfi || methods.polymarket) && (
						<div className="flex flex-wrap items-end gap-3 px-5 pb-4">
							<Field label="匯入期間">
								<Select aria-label="匯入期間" value={rangeMode} disabled={syncing} onChange={event => setRangeMode(event.target.value as SyncRange["mode"])}>
									<option value="all">全部（依各機構查詢上限）</option>
									<option value="week">本週</option>
									<option value="month">本月</option>
									<option value="custom">自訂日期</option>
								</Select>
							</Field>
							{rangeMode === "custom" && (
								<>
									<Field label="匯入開始日期">
										<input
											className="input field-control"
											type="date"
											aria-label="匯入開始日期"
											min="2019-01-01"
											max={end || today}
											value={start}
											disabled={syncing}
											onChange={event => setStart(event.target.value)}
										/>
									</Field>
									<Field label="匯入結束日期">
										<input
											className="input field-control"
											type="date"
											aria-label="匯入結束日期"
											min={start || "2019-01-01"}
											max={today}
											value={end}
											disabled={syncing}
											onChange={event => setEnd(event.target.value)}
										/>
									</Field>
								</>
							)}
							{rangeError && (
								<p role="alert" className="text-error">
									{rangeError}
								</p>
							)}
						</div>
					)}
					<div className="overflow-x-auto">
						<table className="table data-table source-table">
							<thead>
								<tr>
									<th scope="col">機構</th>
									<th scope="col">狀態</th>
									<th scope="col">最後同步／匯入</th>
									<th scope="col">歷史查詢上限</th>
									<th scope="col" className="end-col">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{sources.map(source => {
									const wallet = walletSourceSchema.safeParse(source.id).data;
									const method = methods[source.id];
									const ready = source.status === "ready" && !!method;
									const last = wallet ? runs.find(run => run.sourceId === wallet && /(?:截圖匯入|MCP 匯入)$/.test(run.source))?.date : source.last;
									const connectionAction = ready ? "撤銷" : method === "api" ? "驗證設定" : "重新授權";
									return (
										<tr key={source.id}>
											<td>
												<span className="source-name">
													<InstitutionMark source={source.id} />
													<strong>{source.name}</strong>
													<SourceHelp source={source} method={wallet ? "screenshot" : method} />
												</span>
											</td>
											<td>
												<Badge tone={wallet || !method ? "grey" : ready ? "green" : "amber"}>
													{wallet ? "手動匯入" : !method ? "未接入" : ready ? "已連線" : method === "api" ? "待設定" : source.status === "auth" ? "待授權" : "未連線"}
												</Badge>
											</td>
											<td className="source-last">{last ?? "—"}</td>
											<td className="source-period">{sourceDetails[source.id]?.period ?? "上限待驗證"}</td>
											<td>
												{wallet ? (
													<div className="inline-actions">
														<Button aria-label={`上傳截圖 ${source.name}`} onClick={() => setUploading(wallet)} disabled={syncing}>
															上傳截圖
														</Button>
													</div>
												) : (
													method && (
														<div className="inline-actions">
															<Button
																aria-label={`同步 ${source.name}`}
																onClick={() => sync(source.id, false, ["cathay", "chinatrust", "line", "taishin", "post", "wise", "etherfi", "polymarket"].includes(source.id) ? range : undefined)}
																disabled={syncing || changing || !ready || (["cathay", "chinatrust", "line", "taishin", "post", "wise", "etherfi", "polymarket"].includes(source.id) && !!rangeError)}
															>
																同步
															</Button>
															<Button aria-label={`${connectionAction} ${source.name}`} onClick={() => void toggleConnection(source)} disabled={syncing || changing}>
																{connectionAction}
															</Button>
														</div>
													)
												)}
											</td>
										</tr>
									);
								})}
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
			{uploading && <WalletScreenshotDialog source={uploading} ai={data.ai} upload={uploadWallet} notify={notify} close={() => setUploading(undefined)} />}
			<section className="panel later-panel">
				<PanelTitle>同步紀錄</PanelTitle>
				<div className="overflow-x-auto">
					<table className="table data-table sync-history-table">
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
							{runs.map(run => {
								const expanded = open === run.id;
								const toggle = () => setOpen(expanded ? undefined : run.id);
								const checks = syncChecks(run, sources);
								return (
									<Fragment key={run.id}>
										<tr className="clickable-row" onClick={event => onRowToggle(event, toggle)}>
											<td>
												<Button
													variant="quiet"
													className="sync-caret"
													aria-label={`${expanded ? "收合" : "展開"} ${run.date} ${run.source}`}
													aria-expanded={expanded}
													aria-controls={`run-${run.id}`}
													onClick={event => {
														event.stopPropagation();
														toggle();
													}}
												>
													{expanded ? "▾" : "▸"}
												</Button>
											</td>
											<td>{run.date}</td>
											<td>{run.source}</td>
											<td>
												<Badge tone={run.result === "完成" ? "green" : "amber"}>{run.result}</Badge>
											</td>
											<td className="numeric-col">{run.count} 筆</td>
										</tr>
										{expanded && (
											<tr id={`run-${run.id}`} className="inline-row">
												<td colSpan={5}>
													<ul className="sync-checklist">
														{checks.map(item => (
															<li key={item.sourceId}>
																<SyncSourceLog name={item.name} status={item.status} detail={item.detail} events={item.trace} expanded={checks.length === 1} />
															</li>
														))}
													</ul>
												</td>
											</tr>
										)}
									</Fragment>
								);
							})}
						</tbody>
					</table>
				</div>
			</section>
		</>
	);
}
