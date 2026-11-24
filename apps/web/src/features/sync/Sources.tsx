import {
	ArrowClockwiseIcon,
	ArrowRightIcon,
	ArrowsClockwiseIcon,
	CalendarDotsIcon,
	FileCsvIcon,
	LinkSimpleIcon,
	UploadSimpleIcon
} from "@phosphor-icons/react";
import Papa from "papaparse";
import { type FormEvent, useState } from "react";
import {
	applyRule,
	localTimestamp,
	money,
	type Source,
	type Transaction,
	transactionSchema,
	type Workspace
} from "@/data/model";
import {
	Badge,
	Button,
	Checkbox,
	Dialog,
	Field,
	Glyph,
	type Notify,
	PageHead,
	PanelTitle
} from "@/ui/components";

type Props = {
	data: Workspace;
	update: (fn: (data: Workspace) => Workspace) => boolean;
	notify: Notify;
	sync: (id?: string) => void;
	syncing: boolean;
};
const statusTone = { ready: "green", auth: "amber", manual: "grey", off: "grey" };
const statusLabel = { ready: "已連線", auth: "需重新授權", manual: "手動匯入", off: "已暫停" };
const example =
	"date,name,amount,account\n2026-11-24,社區咖啡店,-110,cash\n2026-11-24,活動設計費,2200,cathay\n";

export default function Sources({ data, update, notify, sync, syncing }: Props) {
	const [source, setSource] = useState<Source>();
	const [importing, setImporting] = useState(false);
	const [showAllRuns, setShowAllRuns] = useState(false);
	const [scheduleEnabled, setScheduleEnabled] = useState(data.schedule.enabled);
	const [scheduleTime, setScheduleTime] = useState(data.schedule.time);
	function changeSource(status: Source["status"]) {
		if (!source) return;
		const saved = update(current => ({
			...current,
			sources: current.sources.map(item => (item.id === source.id ? { ...item, status } : item))
		}));
		notify(
			`${source.name}${status === "ready" ? " 已啟用示範連線" : " 已暫停"}${saved ? "" : "（僅保留在本次頁面）"}`
		);
		setSource(undefined);
	}
	return (
		<>
			<PageHead title="資料同步" description="管理資料來源、匯入帳單和查看同步結果。">
				<Button onClick={() => setImporting(true)}>
					<UploadSimpleIcon size={18} />
					匯入 CSV
				</Button>
				<Button variant="primary" onClick={() => sync()} disabled={syncing}>
					<ArrowsClockwiseIcon size={18} className={syncing ? "spinning" : ""} />
					{syncing ? "同步中…" : "立即同步"}
				</Button>
			</PageHead>
			<div className="sync-grid">
				<section className="panel">
					<PanelTitle>資料來源</PanelTitle>
					<div className="table-scroll">
						<table className="table data-table source-table">
							<thead>
								<tr>
									<th scope="col">來源</th>
									<th scope="col">狀態</th>
									<th scope="col">上次成功時間</th>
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
													<span className="row-sub">{item.type}</span>
												</div>
											</div>
										</td>
										<td>
											<Badge tone={statusTone[item.status]}>{statusLabel[item.status]}</Badge>
										</td>
										<td className="muted tabular">{item.last ?? "—"}</td>
										<td className="end-col">
											<div className="inline-actions">
												{item.status === "ready" && (
													<Button
														variant="icon"
														title="同步此來源"
														aria-label={`同步 ${item.name}`}
														disabled={syncing}
														onClick={() => sync(item.id)}
													>
														<ArrowClockwiseIcon size={17} />
													</Button>
												)}
												<Button
													onClick={() => (item.status === "manual" ? setImporting(true) : setSource(item))}
												>
													{item.status === "auth" ? "重新授權" : item.status === "manual" ? "匯入" : "管理"}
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
							notify(saved ? "已儲存示範排程" : "已更新排程（僅保留在本次頁面）");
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
						<p className="muted">排程設定會保存在此瀏覽器。</p>
						<Button
							type="submit"
							disabled={scheduleEnabled === data.schedule.enabled && scheduleTime === data.schedule.time}
						>
							儲存排程
						</Button>
					</form>
				</section>
			</div>
			<section className="panel later-panel">
				<PanelTitle
					actions={
						<a className="text-link" href="#/review">
							前往核對 <ArrowRightIcon size={15} />
						</a>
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
								<th scope="col">結果</th>
								<th scope="col" className="numeric-col">
									新記錄
								</th>
							</tr>
						</thead>
						<tbody>
							{data.runs.slice(0, showAllRuns ? undefined : 5).map(run => (
								<tr key={run.id}>
									<td className="muted tabular">{run.date}</td>
									<td>{run.source}</td>
									<td>
										<Badge tone={run.result === "完成" ? "green" : "amber"}>{run.result}</Badge>
									</td>
									<td className="numeric-col">{run.count} 筆</td>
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
			{source && (
				<Dialog
					title={source.status === "auth" ? `重新授權 ${source.name}` : `管理 ${source.name}`}
					close={() => setSource(undefined)}
				>
					<div className="dialog-form">
						<p className="dialog-copy">
							{source.status === "auth"
								? "按下模擬授權即可預覽連線成功的狀態。這個流程不需要輸入銀行帳密。"
								: source.report}
						</p>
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
								{source.status === "auth" ? "模擬授權" : source.status === "ready" ? "暫停同步" : "啟用同步"}
							</Button>
						</div>
					</div>
				</Dialog>
			)}
			{importing && (
				<CsvImport
					data={data}
					close={() => setImporting(false)}
					save={rows => {
						const saved = update(current => ({
							...current,
							transactions: [...rows, ...current.transactions],
							runs: [
								{
									id: crypto.randomUUID(),
									date: localTimestamp(),
									source: "CSV 匯入",
									result: "完成",
									count: rows.length
								},
								...current.runs
							]
						}));
						setImporting(false);
						notify(`已匯入 ${rows.length} 筆待核對交易${saved ? "" : "（僅保留在本次頁面）"}`);
					}}
				/>
			)}
		</>
	);
}

function CsvImport({
	data,
	close,
	save
}: {
	data: Workspace;
	close: () => void;
	save: (rows: Transaction[]) => void;
}) {
	const [rows, setRows] = useState<Transaction[]>([]);
	const [message, setMessage] = useState("");
	const [reading, setReading] = useState(false);
	function parse(source: string) {
		setRows([]);
		setMessage("");
		const result = Papa.parse<Record<string, string>>(source, {
			header: true,
			skipEmptyLines: "greedy",
			transformHeader: name => name.trim().toLowerCase()
		});
		if (
			result.errors.length ||
			!["date", "name", "amount", "account"].every(name => result.meta.fields?.includes(name))
		) {
			setMessage("CSV 欄位或格式有誤。請使用 date、name、amount、account。");
			return;
		}
		if (result.data.length > 1000) {
			setMessage("每次可匯入最多 1,000 筆。");
			return;
		}
		const next: Transaction[] = [];
		const fingerprint = (row: Transaction) =>
			JSON.stringify([row.date, row.raw ?? row.name, row.amount, row.account, row.kind]);
		const seen = new Set(data.transactions.map(fingerprint));
		let duplicate = 0;
		for (const [index, record] of result.data.entries()) {
			const account = data.accounts.find(
				item => item.id === record.account?.trim() || item.name === record.account?.trim()
			);
			const signed = Number(record.amount);
			const raw = record.name?.trim();
			const parsed = transactionSchema.safeParse({
				id: crypto.randomUUID(),
				date: record.date?.trim(),
				name: raw,
				raw,
				amount: Math.abs(signed),
				account: account?.id,
				kind: signed > 0 ? "income" : "expense",
				category: "其他",
				status: "pending",
				review: "category"
			});
			if (!signed || !parsed.success) {
				setMessage(`第 ${index + 2} 列有誤。請確認日期、名稱、正負金額及帳戶。`);
				return;
			}
			const key = fingerprint(parsed.data);
			if (seen.has(key)) {
				duplicate++;
				continue;
			}
			seen.add(key);
			next.push(applyRule(parsed.data, data.rules));
		}
		setRows(next);
		setMessage(duplicate ? `略過 ${duplicate} 筆重複交易。` : !next.length ? "這個檔案沒有交易。" : "");
	}
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (rows.length && !reading) save(rows);
	}
	return (
		<Dialog title="匯入 CSV" close={close}>
			<form className="dialog-form" onSubmit={submit}>
				<p className="dialog-copy">
					欄位依序為 <code>date, name, amount, account</code>
					。金額用正值表示收入、負值表示支出。帳戶可填名稱或 ID。
				</p>
				<Field label="選擇 CSV 檔">
					<input
						className="file-input field-control"
						aria-label="選擇 CSV 檔"
						type="file"
						accept=".csv,text/csv"
						disabled={reading}
						onChange={async event => {
							const file = event.target.files?.[0];
							if (!file) {
								setRows([]);
								setMessage("");
								return;
							}
							if (file.size > 1_000_000) {
								setRows([]);
								setMessage("請選擇 1 MB 以下的 CSV。");
								return;
							}
							setReading(true);
							try {
								parse(await file.text());
							} catch {
								setRows([]);
								setMessage("檔案無法讀取。");
							} finally {
								setReading(false);
							}
						}}
					/>
				</Field>
				<Button onClick={() => parse(example)} disabled={reading}>
					<FileCsvIcon size={17} />
					使用示範 CSV
				</Button>
				{message && (
					<p role="status" className="dialog-copy">
						{message}
					</p>
				)}
				{rows.length > 0 && (
					<div className="import-preview">
						<strong>預覽 {rows.length} 筆</strong>
						{rows.slice(0, 4).map(row => (
							<div key={row.id}>
								<span>{row.name}</span>
								<span>
									{row.kind === "income" ? "+" : "−"}
									{money(row.amount, data.accounts.find(account => account.id === row.account)?.currency)}
								</span>
							</div>
						))}
					</div>
				)}
				<div className="form-actions">
					<Button variant="quiet" onClick={close}>
						取消
					</Button>
					<Button variant="primary" type="submit" disabled={!rows.length || reading}>
						匯入{rows.length ? ` ${rows.length} 筆` : ""}
					</Button>
				</div>
			</form>
		</Dialog>
	);
}
