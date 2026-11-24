import {
	ArrowClockwiseIcon,
	ArrowRightIcon,
	ArrowsClockwiseIcon,
	CalendarDotsIcon,
	FileCsvIcon,
	LinkSimpleIcon,
	UploadSimpleIcon
} from "@phosphor-icons/react";
import { type FormEvent, useState } from "react";
import {
	applyRule,
	DEMO_DAY,
	getPayment,
	localTimestamp,
	money,
	type Source,
	type SyncRun,
	type Workspace
} from "@/data/model";
import { officialHelp } from "@/features/sync/sourceCatalog";
import StatementImport, { type ImportOutcome } from "@/features/sync/StatementImport";
import {
	Badge,
	Button,
	Checkbox,
	Dialog,
	Empty,
	Field,
	Glyph,
	type Notify,
	PageHead,
	PanelTitle,
	Select
} from "@/ui/components";
import { preset } from "@/ui/Period";

type Props = {
	data: Workspace;
	update: (fn: (data: Workspace) => Workspace) => boolean;
	notify: Notify;
	sync: (id?: string) => void;
	syncing: boolean;
	hermes: () => void;
};
const statusTone = { ready: "green", auth: "amber", manual: "grey", off: "grey" };
const statusLabel = { ready: "已連線", auth: "需重新授權", manual: "手動匯入", off: "已暫停" };
const scopeLabel = (run: SyncRun) =>
	run.scope?.mode === "range"
		? `${run.scope.start} – ${run.scope.end}`
		: run.scope?.mode === "full"
			? "全量"
			: "—";

export default function Sources({ data, update, notify, sync, syncing, hermes }: Props) {
	const [source, setSource] = useState<Source>();
	const [scope, setScope] = useState<Source>();
	const [importing, setImporting] = useState<{ source?: Source; job?: SyncRun }>();
	const [report, setReport] = useState<SyncRun>();
	const [showAllRuns, setShowAllRuns] = useState(false);
	const [scheduleEnabled, setScheduleEnabled] = useState(data.schedule.enabled);
	const [scheduleTime, setScheduleTime] = useState(data.schedule.time);
	const ai = new URLSearchParams(location.hash.split("?")[1]).get("view") === "ai";
	function changeSource(status: Source["status"]) {
		if (!source) return;
		const saved = update(current => ({
			...current,
			sources: current.sources.map(item => (item.id === source.id ? { ...item, status } : item))
		}));
		notify(saved ? `${source.name} ${status === "ready" ? "已啟用" : "已暫停"}` : "未能儲存資料來源設定");
		setSource(undefined);
	}
	function begin(selected: Source, range: SyncRun["scope"]) {
		const run: SyncRun = {
			id: crypto.randomUUID(),
			date: localTimestamp(),
			source: selected.name,
			sourceId: selected.id,
			result: "等待匯入",
			scope: range,
			count: 0
		};
		update(current => ({ ...current, runs: [run, ...current.runs] }));
		setScope(undefined);
		setImporting({ job: run, source: selected });
	}
	function saveImport(result: ImportOutcome) {
		const prior = importing?.job;
		const imported: SyncRun = {
			...prior,
			id: prior?.id ?? crypto.randomUUID(),
			source: prior?.source ?? "CSV 匯入",
			date: localTimestamp(),
			result: "完成",
			count: result.rows.length,
			rowIds: result.rows.map(row => row.id),
			duplicates: result.duplicates,
			skipped: result.skipped,
			account: result.account
		};
		const saved = update(current => ({
			...current,
			transactions: [...result.rows, ...current.transactions],
			accounts: [...current.accounts, ...result.accounts],
			runs: [imported, ...current.runs.filter(run => run.id !== prior?.id)],
			sources:
				result.rows.length && prior?.sourceId
					? current.sources.map(item =>
							item.id === prior.sourceId ? { ...item, last: imported.date } : item
						)
					: current.sources
		}));
		setImporting(undefined);
		notify(
			saved
				? `新增 ${result.rows.length} 筆 · 重複 ${result.duplicates} 筆 · 區間外 ${result.skipped} 筆`
				: "未能保存匯入結果"
		);
	}
	return (
		<>
			<PageHead title={ai ? "AI 設定" : "資料同步"}>
				{!ai && (
					<>
						<Button onClick={() => setImporting({})}>
							<UploadSimpleIcon size={18} />
							匯入 CSV / TSV
						</Button>
						<Button variant="primary" onClick={() => sync()} disabled={syncing}>
							<ArrowsClockwiseIcon size={18} className={syncing ? "spinning" : ""} />
							{syncing ? "同步中…" : "立即同步"}
						</Button>
					</>
				)}
			</PageHead>
			<nav className="segmented source-tabs" aria-label="同步頁籤">
				<a href="#/sync" aria-current={ai ? undefined : "page"}>
					同步來源
				</a>
				<a href="#/sync?view=ai" aria-current={ai ? "page" : undefined}>
					AI 設定
				</a>
			</nav>
			{ai ? (
				<LocalAi data={data} update={update} notify={notify} />
			) : (
				<>
					<div className="sync-grid">
						<section className="panel">
							<PanelTitle>銀行與支付來源</PanelTitle>
							<div className="table-scroll">
								<table className="table data-table source-table">
									<thead>
										<tr>
											<th scope="col">來源</th>
											<th scope="col">狀態</th>
											<th scope="col">上次成功</th>
											<th scope="col" className="end-col">
												操作
											</th>
										</tr>
									</thead>
									<tbody>
										{data.sources.map(item => (
											<tr key={item.id}>
												<td>
													<div className="row-identity">
														<Glyph tone={item.tone}>
															{item.status === "manual" ? <FileCsvIcon size={19} /> : <b>{item.initial}</b>}
														</Glyph>
														<div>
															<span className="row-name">{item.name}</span>
															<span className="row-sub">{item.report}</span>
														</div>
													</div>
												</td>
												<td>
													<Badge tone={statusTone[item.status]}>{statusLabel[item.status]}</Badge>
												</td>
												<td className="muted tabular">{item.last ?? "—"}</td>
												<td className="end-col">
													<div className="inline-actions">
														{officialHelp[item.id] && (
															<a
																className="text-link source-help"
																href={officialHelp[item.id]}
																target="_blank"
																rel="noopener noreferrer"
															>
																官方說明
															</a>
														)}
														{item.status === "manual" ? (
															<Button onClick={() => setImporting({})}>匯入</Button>
														) : (
															<>
																{item.status === "ready" && (
																	<Button
																		variant="icon"
																		title="立即同步"
																		aria-label={`立即同步 ${item.name}`}
																		disabled={syncing}
																		onClick={() => sync(item.id)}
																	>
																		<ArrowClockwiseIcon size={17} />
																	</Button>
																)}
																<Button onClick={() => setScope(item)} aria-label={`同步 ${item.name}`}>
																	同步
																</Button>
																<Button
																	onClick={() => setSource(item)}
																	aria-label={
																		item.status === "auth" ? `重新授權 ${item.name}` : `管理 ${item.name}`
																	}
																>
																	{item.status === "auth" ? "重新授權" : "管理"}
																</Button>
															</>
														)}
													</div>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</section>
						<div className="stack">
							<section className="panel inset-panel schedule-panel">
								<PanelTitle
									actions={
										<Glyph tone="lime">
											<CalendarDotsIcon size={20} />
										</Glyph>
									}
								>
									每日排程
								</PanelTitle>
								<form
									onSubmit={event => {
										event.preventDefault();
										const saved = update(current => ({
											...current,
											schedule: { enabled: scheduleEnabled, time: scheduleTime }
										}));
										notify(saved ? "已儲存排程" : "未能儲存排程");
									}}
								>
									<label className="check-label">
										<Checkbox
											checked={scheduleEnabled}
											onChange={event => setScheduleEnabled(event.target.checked)}
										/>
										啟用每日同步
									</label>
									<Field label="同步時間（台北）">
										<input
											className="input field-control"
											type="time"
											required
											value={scheduleTime}
											disabled={!scheduleEnabled}
											onChange={event => setScheduleTime(event.target.value)}
										/>
									</Field>
									<Button
										type="submit"
										disabled={
											scheduleEnabled === data.schedule.enabled && scheduleTime === data.schedule.time
										}
									>
										儲存排程
									</Button>
								</form>
							</section>
							<section className="panel inset-panel">
								<PanelTitle>Hermes 暫存</PanelTitle>
								<Button variant="primary" onClick={hermes}>
									新增暫存
								</Button>
							</section>
							<section className="panel inset-panel">
								<PanelTitle>辨識規則</PanelTitle>
								<a className="text-link" href="#/settings">
									商家與結帳方式 <ArrowRightIcon size={15} />
								</a>
							</section>
						</div>
					</div>
					<section className="panel later-panel">
						<PanelTitle
							actions={
								<>
									{" "}
									<a className="text-link" href="#/review">
										前往核對 <ArrowRightIcon size={15} />
									</a>
									<a className="btn control control-quiet" href="#/settings?section=reset">
										重設帳本
									</a>
								</>
							}
						>
							同步紀錄
						</PanelTitle>
						<div className="table-scroll">
							<table className="table data-table general-table">
								<thead>
									<tr>
										<th scope="col">時間（台北）</th>
										<th scope="col">來源</th>
										<th scope="col">範圍</th>
										<th scope="col">狀態</th>
										<th scope="col" className="numeric-col">
											新增
										</th>
										<th scope="col" className="end-col">
											操作
										</th>
									</tr>
								</thead>
								<tbody>
									{data.runs.slice(0, showAllRuns ? undefined : 5).map(run => (
										<tr key={run.id}>
											<td className="muted tabular">{run.date}</td>
											<td>{run.source}</td>
											<td>{scopeLabel(run)}</td>
											<td>
												<Badge tone={run.result === "完成" ? "green" : "amber"}>{run.result}</Badge>
											</td>
											<td className="numeric-col">{run.count} 筆</td>
											<td className="end-col">
												{run.result === "等待匯入" ? (
													<Button
														onClick={() =>
															setImporting({
																job: run,
																source: data.sources.find(item => item.id === run.sourceId)
															})
														}
													>
														繼續匯入
													</Button>
												) : (
													<Button onClick={() => setReport(run)}>查看明細</Button>
												)}
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
						{data.runs.length > 5 && (
							<div className="panel-caption">
								<Button onClick={() => setShowAllRuns(!showAllRuns)}>
									{showAllRuns ? "收合較舊的紀錄" : "查看全部紀錄"}
								</Button>
							</div>
						)}
					</section>
				</>
			)}
			{scope && (
				<ScopeEditor source={scope} close={() => setScope(undefined)} begin={range => begin(scope, range)} />
			)}
			{source && (
				<Dialog
					title={source.status === "auth" ? `重新授權 ${source.name}` : `管理 ${source.name}`}
					close={() => setSource(undefined)}
				>
					<div className="dialog-form">
						<div className="dialog-source">
							<Glyph tone={source.tone}>
								<LinkSimpleIcon size={19} />
							</Glyph>
							<strong>{source.name}</strong>
							<Badge tone={statusTone[source.status]}>{statusLabel[source.status]}</Badge>
						</div>
						<div className="form-actions">
							<Button variant="quiet" onClick={() => setSource(undefined)}>
								關閉
							</Button>
							<Button
								variant={source.status === "ready" ? "default" : "primary"}
								disabled={syncing}
								onClick={() => changeSource(source.status === "ready" ? "off" : "ready")}
							>
								{source.status === "auth" ? "確認授權" : source.status === "ready" ? "暫停同步" : "啟用同步"}
							</Button>
						</div>
					</div>
				</Dialog>
			)}
			{importing && (
				<StatementImport
					data={data}
					source={importing.source}
					job={importing.job}
					close={() => setImporting(undefined)}
					save={saveImport}
				/>
			)}
			{report && (
				<Dialog title={`${report.source} · 匯入明細`} close={() => setReport(undefined)}>
					<div className="dialog-form">
						<p>
							{scopeLabel(report)} · 新增 {report.count} 筆
							{report.duplicates != null &&
								` · 重複 ${report.duplicates} 筆 · 區間外 ${report.skipped ?? 0} 筆`}
						</p>
						{report.rowIds?.length ? (
							<div className="table-scroll">
								<table className="table data-table sync-report-table">
									<thead>
										<tr>
											<th scope="col">交易日期</th>
											<th scope="col">摘要</th>
											<th scope="col">幣別</th>
											<th scope="col" className="numeric-col">
												金額
											</th>
										</tr>
									</thead>
									<tbody>
										{data.transactions
											.filter(row => report.rowIds?.includes(row.id))
											.slice(0, 50)
											.map(row => {
												const account = data.accounts.find(account => account.id === row.account);
												return (
													<tr key={row.id}>
														<td>{row.date}</td>
														<td>
															<a className="text-link" href={`#/ledger?item=${row.id}`}>
																{row.name}
															</a>
														</td>
														<td>{account?.currency}</td>
														<td className="numeric-col">
															{money(row.kind === "expense" ? -row.amount : row.amount, account?.currency)}
														</td>
													</tr>
												);
											})}
									</tbody>
								</table>
							</div>
						) : (
							<Empty text={report.count > 0 ? "沒有保留可開啟的匯入明細" : "此次沒有新增交易"} />
						)}
					</div>
				</Dialog>
			)}
		</>
	);
}

function ScopeEditor({
	source,
	close,
	begin
}: {
	source: Source;
	close: () => void;
	begin: (range: SyncRun["scope"]) => void;
}) {
	const [mode, setMode] = useState<"full" | "range">("full");
	const [error, setError] = useState("");
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const start = String(form.get("start") ?? "");
		const end = String(form.get("end") ?? "");
		if (mode === "range" && start > end) {
			setError("結束日期不能早於開始日期。");
			return;
		}
		begin(mode === "range" ? { mode, start, end } : { mode });
	}
	return (
		<Dialog title={`${source.name} · 同步範圍`} close={close}>
			<form className="dialog-form" onSubmit={submit}>
				<fieldset className="inline-radios">
					<legend>同步類型</legend>
					<label>
						<input type="radio" name="scope" checked={mode === "full"} onChange={() => setMode("full")} />
						全量
					</label>
					<label>
						<input type="radio" name="scope" checked={mode === "range"} onChange={() => setMode("range")} />
						指定日期
					</label>
				</fieldset>
				{mode === "range" && (
					<div className="form-grid">
						<Field label="開始日期">
							<input
								className="input field-control"
								name="start"
								type="date"
								defaultValue={preset("month").start}
								required
							/>
						</Field>
						<Field label="結束日期">
							<input
								className="input field-control"
								name="end"
								type="date"
								defaultValue={DEMO_DAY}
								required
							/>
						</Field>
					</div>
				)}
				{error && (
					<p className="form-error" role="alert">
						{error}
					</p>
				)}
				<div className="form-actions">
					<Button variant="quiet" onClick={close}>
						取消
					</Button>
					<Button variant="primary" type="submit">
						建立同步
					</Button>
				</div>
			</form>
		</Dialog>
	);
}

const models = {
	off: [],
	ollama: ["qwen2.5:7b", "llama3.2"],
	lmstudio: ["qwen2.5-7b-instruct", "gemma-3-4b-it"]
};
function LocalAi({ data, update, notify }: Pick<Props, "data" | "update" | "notify">) {
	const [provider, setProvider] = useState(data.ai?.provider ?? "off");
	const [model, setModel] = useState(data.ai?.model ?? "");
	const [options, setOptions] = useState<string[]>(data.ai?.model ? [data.ai.model] : []);
	const [result, setResult] = useState("");
	const [raw, setRaw] = useState("LINE PAY * LOUISA");
	return (
		<section className="panel">
			<PanelTitle>本機 AI 模型</PanelTitle>
			<form
				className="panel-inner stack"
				onSubmit={event => {
					event.preventDefault();
					const saved = update(current => ({
						...current,
						ai: { provider, model: provider === "off" ? "" : model }
					}));
					notify(saved ? "已儲存 AI 設定" : "未能儲存 AI 設定");
				}}
			>
				<div className="inline-fields rule-form">
					<Field label="Provider">
						<Select
							value={provider}
							onChange={event => {
								setProvider(event.target.value as typeof provider);
								setOptions([]);
								setModel("");
								setResult("");
							}}
						>
							<option value="off">停用</option>
							<option value="ollama">Ollama</option>
							<option value="lmstudio">LM Studio</option>
						</Select>
					</Field>
					<Field label="模型">
						<Select
							value={model}
							disabled={provider === "off"}
							onChange={event => setModel(event.target.value)}
						>
							<option value="">請選擇</option>
							{options.map(item => (
								<option key={item}>{item}</option>
							))}
						</Select>
					</Field>
					<Button disabled={provider === "off"} onClick={() => setOptions(models[provider])}>
						讀取模型清單
					</Button>
					<Button type="submit" variant="primary">
						儲存設定
					</Button>
				</div>
				<div className="inline-fields rule-form">
					<Field label="測試交易摘要">
						<input
							className="input field-control"
							value={raw}
							onChange={event => setRaw(event.target.value)}
						/>
					</Field>
					<Button
						disabled={!model || !raw.trim()}
						onClick={() => {
							const transaction = applyRule(
								{
									id: "",
									name: raw,
									raw,
									account: "cube",
									date: DEMO_DAY,
									status: "pending",
									kind: "expense",
									amount: 100
								},
								data.rules
							);
							setResult(
								`${transaction.name} · ${transaction.category ?? "未分類"} · ${getPayment(transaction, data.accounts, data.rules).channel}`
							);
						}}
					>
						測試模型
					</Button>
				</div>
				{result && <output aria-live="polite">{result}</output>}
			</form>
		</section>
	);
}
