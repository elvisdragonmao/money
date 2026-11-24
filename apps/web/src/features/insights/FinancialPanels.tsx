import { ArrowRightIcon, CaretRightIcon, TargetIcon } from "@phosphor-icons/react";
import { useState } from "react";
import {
	assetSummary,
	cashFlow,
	DEMO_DAY,
	getPayment,
	money,
	meals,
	rates,
	shortDate,
	standardAmount,
	totals,
	type Transaction,
	type Workspace
} from "@/data/model";
import Chart, { axis, plotColors, plotGrid, tooltip } from "@/features/insights/Chart";
import { Badge, Empty, Glyph, PanelTitle } from "@/ui/components";
import { dateOffset, duration, inRange, type Period, periodText } from "@/ui/Period";

export const palette = { income: "#68804f", expense: "#b75b45", cash: "#3e6f7c" };
export const signed = (value: number) => (value > 0 ? `+${money(value)}` : money(value));
export const goal = 1_000_000;
export function median(values: number[]) {
	const sorted = values.toSorted((a, b) => a - b);
	const i = Math.floor(sorted.length / 2);
	return !sorted.length ? undefined : sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
}
function amount(value: number | undefined) {
	return value === undefined ? "—" : money(value);
}

export function AssetHero({ data, compact = false }: { data: Workspace; compact?: boolean }) {
	const value = assetSummary(data);
	const percent = Math.max(0, Math.min(100, (value.net / goal) * 100));
	return (
		<section className={`asset-hero ${compact ? "asset-hero-compact" : "asset-hero-wide"}`}>
			<div className="hero-total">
				<h2>淨資產</h2>
				<strong>{money(value.net)}</strong>
				{compact ? (
					<>
						<div className="asset-composition" role="img" aria-label="資金組成">
							{[value.available, value.reserved, value.investing + value.receivable].map((part, index) => (
								<i key={index} style={{ flexGrow: Math.max(0, part) }} />
							))}
						</div>
						<dl className="amount-list hero-amount-list">
							<div>
								<dt>可用資金</dt>
								<dd>{money(value.available)}</dd>
							</div>
							<div>
								<dt>待入帳刷卡保留額</dt>
								<dd>{money(value.reserved)}</dd>
							</div>
							<div>
								<dt>投資與應收代墊</dt>
								<dd>{money(value.investing + value.receivable)}</dd>
							</div>
						</dl>
					</>
				) : (
					<p>已扣信用卡應付與刷卡保留額</p>
				)}
			</div>
			{compact ? (
				<div className="hero-bottom">
					<span>帳上現金 {money(value.cash)}</span>
					<a
						className="btn control"
						href="#/overview?section=assets"
						onClick={event => {
							const target = document.getElementById("asset-section");
							if (target) {
								event.preventDefault();
								target.scrollIntoView({ block: "start" });
								target.focus({ preventScroll: true });
							}
						}}
					>
						查看帳戶明細
					</a>
				</div>
			) : (
				<>
					<dl className="amount-list">
						<div>
							<dt>手頭可用台幣</dt>
							<dd>{money(value.localCash)}</dd>
						</div>
						<div>
							<dt>預留卡費後</dt>
							<dd>{money(value.localCash - value.debt - value.reserved)}</dd>
						</div>
					</dl>
					<div className="hero-goal">
						<h2>大四畢業存款目標</h2>
						<strong>{percent.toFixed(1)}%</strong>
						<progress className="progress" value={percent} max={100} aria-label="存款目標進度" />
						<span>距目標 {money(Math.max(0, goal - value.net))}</span>
					</div>
				</>
			)}
			{compact && (
				<details className="calculation-details">
					<summary>計算明細</summary>
					<dl className="amount-list">
						<div>
							<dt>帳上現金</dt>
							<dd>{money(value.cash)}</dd>
						</div>
						<div>
							<dt>投資估值</dt>
							<dd>{money(value.investing)}</dd>
						</div>
						<div>
							<dt>代墊應收</dt>
							<dd>{money(value.receivable)}</dd>
						</div>
						<div>
							<dt>信用卡應付</dt>
							<dd>{money(-value.debt)}</dd>
						</div>
						<div>
							<dt>刷卡保留額</dt>
							<dd>{money(-value.reserved)}</dd>
						</div>
					</dl>
				</details>
			)}
		</section>
	);
}

function buckets(rows: Transaction[], period: Period) {
	if (period.mode === "day" || period.start === period.end) {
		return [0, 6, 12, 18].map(hour => ({
			label: `${String(hour).padStart(2, "0")} 時`,
			rows: rows.filter(row => {
				const inferredHour = row.meal === "早餐" ? 8 : row.meal === "午餐" ? 12 : row.meal ? 19 : 10;
				const rowHour = row.time ? +row.time.slice(0, 2) : inferredHour;
				return rowHour >= hour && rowHour < hour + 6;
			})
		}));
	}
	const end =
		period.end > DEMO_DAY && period.start <= DEMO_DAY
			? rows.reduce((max, row) => (row.date > max ? row.date : max), DEMO_DAY)
			: period.end;
	const days = duration({ start: period.start, end });
	const step = Math.max(1, Math.ceil(days / (period.mode === "week" ? 7 : 6)));
	return Array.from({ length: Math.ceil(days / step) }, (_, i) => {
		const start = dateOffset(period.start, i * step);
		const last = dateOffset(period.start, Math.min(days - 1, (i + 1) * step - 1));
		return {
			label: start === last ? shortDate(start) : `${shortDate(start)}–${shortDate(last)}`,
			rows: rows.filter(row => row.date >= start && row.date <= last)
		};
	});
}

export function TrendPanel({ data, period, rows }: { data: Workspace; period: Period; rows: Transaction[] }) {
	const [selected, choose] = useState<number>();
	const total = totals(rows, data.accounts);
	const flow = cashFlow(rows, data.accounts);
	const groups = buckets(rows, period).map(group => ({
		...group,
		...totals(group.rows, data.accounts),
		flow: cashFlow(group.rows, data.accounts)
	}));
	const current = selected === undefined ? undefined : groups[selected];
	return (
		<section className="panel chart-panel trend-panel">
			<PanelTitle actions={<span className="muted">{periodText(period)}</span>}>收支趨勢</PanelTitle>
			<dl className="trend-totals">
				<div>
					<dt>實際收入</dt>
					<dd className="positive">{money(total.income)}</dd>
				</div>
				<div>
					<dt>實際支出</dt>
					<dd>{money(total.expense)}</dd>
				</div>
				<div>
					<dt>現金淨流</dt>
					<dd className={flow < 0 ? "negative" : "positive"}>{signed(flow)}</dd>
				</div>
			</dl>
			{rows.length ? (
				<Chart
					label="收入、支出及現金淨流圖"
					className="short-chart"
					onSelect={(_, index) => choose(index)}
					option={{
						grid: { ...plotGrid, top: 13, bottom: 30 },
						tooltip: { ...tooltip, trigger: "axis", valueFormatter: value => money(Number(value)) },
						xAxis: { ...axis, type: "category", data: groups.map(group => group.label) },
						yAxis: {
							...axis,
							type: "value",
							axisLabel: {
								...axis.axisLabel,
								formatter: (value: number) => (Math.abs(value) >= 1000 ? `${value / 1000}k` : String(value))
							}
						},
						series: [
							{
								name: "收入",
								type: "bar",
								barMaxWidth: 18,
								data: groups.map(group => group.income),
								itemStyle: { color: palette.income, borderRadius: [3, 3, 0, 0] }
							},
							{
								name: "支出",
								type: "bar",
								barMaxWidth: 18,
								data: groups.map(group => group.expense),
								itemStyle: { color: palette.expense, borderRadius: [3, 3, 0, 0] }
							},
							{
								name: "現金淨流",
								type: "line",
								data: groups.map(group => group.flow),
								symbolSize: 6,
								itemStyle: { color: palette.cash }
							}
						]
					}}
				/>
			) : (
				<Empty text="此期間沒有交易" />
			)}
			<div className="chart-legend">
				{Object.entries({ 收入: palette.income, 支出: palette.expense, 現金淨流: palette.cash }).map(
					([label, color]) => (
						<span key={label}>
							<i style={{ background: color }} />
							{label}
						</span>
					)
				)}
			</div>
			{current && (
				<p className="bucket-detail" role="status">
					{current.label} · 收入 {money(current.income)} · 支出 {money(current.expense)} · 淨流{" "}
					{signed(current.flow)}
				</p>
			)}
			<details className="calculation-details">
				<summary>統計口徑</summary>
				<p>收支依交易日計入。現金淨流包含信用卡扣款、代墊與回款。本人互轉兩端互抵。</p>
			</details>
		</section>
	);
}

export const expenseRows = (rows: Transaction[]) =>
	rows
		.filter(row => row.status === "done" && !row.skip)
		.flatMap(row =>
			row.kind === "expense"
				? [row]
				: (row.kind === "advance" || row.kind === "split") && row.own
					? [{ ...row, amount: row.own }]
					: []
		);
export const incomeRows = (rows: Transaction[]) =>
	rows.filter(row => row.status === "done" && row.kind === "income");
function groupRows(rows: Transaction[], data: Workspace, key: (row: Transaction) => string) {
	const groups = new Map<string, { value: number; rows: Transaction[] }>();
	for (const row of rows) {
		const name = key(row);
		const group = groups.get(name) ?? { value: 0, rows: [] };
		group.value += standardAmount(row, data.accounts);
		group.rows.push(row);
		groups.set(name, group);
	}
	return [...groups].map(([name, group]) => ({ name, ...group })).sort((a, b) => b.value - a.value);
}

export function BreakdownTree({
	title,
	data,
	rows
}: {
	title: string;
	data: Workspace;
	rows: Transaction[];
}) {
	const [selected, setSelected] = useState("");
	const groups = groupRows(rows, data, row => row.category ?? "其他");
	const current = groups.find(group => group.name === selected);
	return (
		<section className="panel chart-panel">
			<PanelTitle actions={<strong>{money(groups.reduce((sum, group) => sum + group.value, 0))}</strong>}>
				{title}
			</PanelTitle>
			{groups.length ? (
				<>
					<Chart
						className="treemap-chart"
						label={title}
						onSelect={name => setSelected(selected === name ? "" : name)}
						option={{
							tooltip: { ...tooltip, trigger: "item", valueFormatter: value => money(Number(value)) },
							color: plotColors,
							series: [
								{
									type: "treemap",
									roam: false,
									nodeClick: false,
									breadcrumb: { show: false },
									label: { show: true, color: "#fff", overflow: "truncate" },
									itemStyle: { borderColor: "#fff", gapWidth: 3, borderWidth: 1, borderRadius: 4 },
									left: 14,
									right: 14,
									top: 2,
									bottom: 0,
									data: groups.map(({ name, value }) => ({ name, value }))
								}
							]
						}}
					/>
					<div className="breakdown-buttons">
						{groups.map(group => (
							<button
								type="button"
								key={group.name}
								aria-pressed={selected === group.name}
								onClick={() => setSelected(selected === group.name ? "" : group.name)}
							>
								{group.name}
							</button>
						))}
					</div>
					{current && (
						<div className="panel-inner">
							<h3>{current.name} · 商家與明細</h3>
							<dl className="amount-list">
								{groupRows(current.rows, data, row => row.name).map(group => (
									<div key={group.name}>
										<dt>
											{group.name} · {group.rows.length} 筆
										</dt>
										<dd>{money(group.value)}</dd>
									</div>
								))}
							</dl>
						</div>
					)}
				</>
			) : (
				<Empty text="此期間沒有符合的交易" />
			)}
		</section>
	);
}

export function BreakdownPie({
	title,
	data,
	rows,
	payment = false,
	alternate
}: {
	title: string;
	data: Workspace;
	rows: Transaction[];
	payment?: boolean;
	alternate?: Transaction[];
}) {
	const [direction, setDirection] = useState<"expense" | "income">("expense");
	const [mode, setMode] = useState<"channel" | "source">("channel");
	const groups = groupRows(direction === "income" && alternate ? alternate : rows, data, row =>
		payment ? getPayment(row, data.accounts, data.rules)[mode] : (row.category ?? "其他")
	);
	const total = groups.reduce((sum, group) => sum + group.value, 0);
	return (
		<section className="panel chart-panel">
			<PanelTitle
				actions={
					alternate ? (
						<div className="segmented">
							<button
								type="button"
								aria-pressed={direction === "expense"}
								onClick={() => setDirection("expense")}
							>
								支出
							</button>
							<button
								type="button"
								aria-pressed={direction === "income"}
								onClick={() => setDirection("income")}
							>
								收入
							</button>
						</div>
					) : (
						payment && (
							<div className="segmented">
								<button type="button" aria-pressed={mode === "channel"} onClick={() => setMode("channel")}>
									結帳方式
								</button>
								<button type="button" aria-pressed={mode === "source"} onClick={() => setMode("source")}>
									扣款來源
								</button>
							</div>
						)
					)
				}
			>
				{title}
			</PanelTitle>
			{groups.length ? (
				<div className="donut-layout">
					<Chart
						className="donut"
						label={title}
						option={{
							tooltip: { ...tooltip, trigger: "item", valueFormatter: value => money(Number(value)) },
							color: plotColors,
							series: [
								{
									type: "pie",
									radius: ["56%", "87%"],
									label: { show: false },
									itemStyle: { borderColor: "#fff", borderWidth: 2 },
									data: groups.map(({ name, value }) => ({ name, value }))
								}
							]
						}}
					/>
					<ul className="donut-legend full-legend">
						{groups.map(({ name, value }, i) => (
							<li key={name}>
								<i style={{ background: plotColors[i % plotColors.length] }} />
								<span>{name}</span>
								<span>{((value / total) * 100).toFixed(1)}%</span>
								<strong>{money(value)}</strong>
							</li>
						))}
					</ul>
				</div>
			) : (
				<Empty text="此期間沒有符合的交易" />
			)}
		</section>
	);
}

export function MealPanel({
	data,
	rows,
	period,
	edit
}: {
	data: Workspace;
	rows: Transaction[];
	period: Period;
	edit?: boolean;
}) {
	const groups = new Map<string, number>();
	for (const row of expenseRows(rows)) {
		if (!row.meal) continue;
		const key = `${row.date}/${row.meal}`;
		groups.set(key, (groups.get(key) ?? 0) + standardAmount(row, data.accounts));
	}
	const dates = [...new Set([...groups.keys()].map(key => key.split("/")[0]))].sort();
	const series = meals.map(name => ({
		name,
		values: dates.map(date => groups.get(`${date}/${name}`) ?? null)
	}));
	const missing = data.transactions.filter(
		row => row.status === "pending" && row.review === "meal" && inRange(row.date, period)
	);
	return (
		<section className="panel chart-panel meals-panel">
			<PanelTitle
				actions={
					<span>
						每餐中位數 <strong>{amount(median([...groups.values()]))}</strong>
					</span>
				}
			>
				每餐價格
			</PanelTitle>
			<div className="meal-grid">
				{series.map(({ name, values }) => {
					const present = values.filter((value): value is number => value !== null);
					return (
						<div key={name} className="meal-stat">
							<div>{name}中位數</div>
							<strong>{amount(median(present))}</strong>
							<span>
								{present.length
									? `${money(Math.min(...present))}–${money(Math.max(...present))} · ${present.length} 餐`
									: "無紀錄"}
							</span>
						</div>
					);
				})}
			</div>
			{dates.length > 0 && (
				<Chart
					label="每日各餐別價格"
					className="short-chart"
					option={{
						color: plotColors,
						grid: plotGrid,
						tooltip: {
							...tooltip,
							trigger: "axis",
							valueFormatter: value => (value == null ? "—" : money(Number(value)))
						},
						xAxis: { ...axis, type: "category", data: dates.map(shortDate) },
						yAxis: { ...axis, type: "value" },
						series: series.map(({ name, values }) => ({
							name,
							type: "line",
							data: values,
							connectNulls: false,
							symbolSize: 6
						}))
					}}
				/>
			)}
			{edit && (
				<div className="meal-missing">
					<h3>缺少餐次</h3>
					{missing.length ? (
						missing.map(row => (
							<div key={row.id}>
								<span>
									{shortDate(row.date)} · {row.meal}
								</span>
								<a className="btn control" href={`#/review?view=missing&item=${row.id}`}>
									處理 <ArrowRightIcon size={14} />
								</a>
							</div>
						))
					) : (
						<span className="muted">無缺少餐次</span>
					)}
				</div>
			)}
		</section>
	);
}

export function GoalPanel({ net }: { net: number }) {
	const percent = Math.max(0, Math.min(100, (net / goal) * 100));
	return (
		<section className="panel inset-panel goal-panel">
			<PanelTitle
				actions={
					<Glyph tone="lime">
						<TargetIcon size={19} />
					</Glyph>
				}
			>
				大四畢業存款目標
			</PanelTitle>
			<strong>{money(net)}</strong>
			<p>目標 {money(goal)}</p>
			<progress className="progress progress-primary" value={percent} max="100" aria-label="儲蓄目標進度" />
			<div className="goal-footer">
				<span>{percent.toFixed(1)}%</span>
				<span>{net >= goal ? "已達標" : `尚差 ${money(goal - net)}`}</span>
			</div>
		</section>
	);
}

function HistoryChart({
	data,
	title,
	balance,
	span,
	accountIds
}: {
	data: Workspace;
	title: string;
	balance: number;
	span: "month" | "year";
	accountIds?: string[];
}) {
	const steps = span === "month" ? 7 : 12;
	const stride = span === "month" ? 5 : 30;
	const dates = Array.from({ length: steps }, (_, i) => dateOffset(DEMO_DAY, -(steps - 1 - i) * stride));
	const values = dates.map(date => {
		const later = data.transactions.filter(
			row => row.date > date && row.date <= DEMO_DAY && row.status === "done" && !row.skip
		);
		const delta = accountIds
			? later.reduce((sum, row) => {
					const direct = accountIds.includes(row.account)
						? standardAmount(row, data.accounts) *
							(row.kind === "income" || row.kind === "repayment" ? 1 : -1)
						: 0;
					const incoming =
						row.peer && accountIds.includes(row.peer.account)
							? row.peer.amount *
								rates[data.accounts.find(account => account.id === row.peer?.account)?.currency ?? "TWD"]
							: 0;
					return sum + direct + incoming;
				}, 0)
			: totals(later, data.accounts).net;
		return Math.round(balance - delta);
	});
	return (
		<Chart
			className="short-chart"
			label={title}
			option={{
				grid: { ...plotGrid, bottom: 27 },
				tooltip: { ...tooltip, trigger: "axis", valueFormatter: value => money(Number(value)) },
				xAxis: { ...axis, type: "category", boundaryGap: false, data: dates.map(shortDate) },
				yAxis: {
					...axis,
					type: "value",
					scale: true,
					axisLabel: {
						...axis.axisLabel,
						formatter: (value: number) =>
							Math.abs(value) >= 1000 ? `${Math.round(value / 1000)}k` : String(value)
					}
				},
				series: [
					{
						name: title,
						type: "line",
						data: values,
						symbolSize: 5,
						itemStyle: { color: palette.cash },
						areaStyle: { color: "#3e6f7c20" }
					}
				]
			}}
		/>
	);
}

export function AssetSection({ data }: { data: Workspace }) {
	const [span, setSpan] = useState<"month" | "year">("month");
	const [institutionsOpen, setInstitutionsOpen] = useState<string[]>([]);
	const value = assetSummary(data);
	const banks = new Map<string, typeof value.tracked>();
	for (const entry of value.tracked) {
		const id = entry.account.source ?? entry.account.id;
		banks.set(id, [...(banks.get(id) ?? []), entry]);
	}
	const groups = [
		{ name: "銀行及外幣存款", items: value.tracked.filter(item => item.account.type === "銀行帳戶") },
		{
			name: "支付錢包與現金",
			items: value.tracked.filter(item => ["電子支付", "現金"].includes(item.account.type))
		},
		{ name: "投資部位", items: value.tracked.filter(item => item.account.type === "投資") }
	];
	const total = (entries: typeof value.tracked) =>
		entries.reduce((sum, { account, balance }) => sum + balance * rates[account.currency], 0);
	return (
		<section className="asset-section" id="asset-section" tabIndex={-1}>
			<div className="section-heading">
				<h2>資產與帳戶</h2>
				<a className="text-link" href="#/accounts">
					帳戶清冊 <ArrowRightIcon size={15} />
				</a>
			</div>
			<div className="asset-board">
				<section className="panel chart-panel">
					<PanelTitle
						actions={
							<div className="segmented">
								<button type="button" aria-pressed={span === "month"} onClick={() => setSpan("month")}>
									近一個月
								</button>
								<button type="button" aria-pressed={span === "year"} onClick={() => setSpan("year")}>
									近一年
								</button>
							</div>
						}
					>
						淨資產變化
					</PanelTitle>
					<HistoryChart data={data} title="淨資產" balance={value.net} span={span} />
				</section>
				<div className="stack">
					<GoalPanel net={value.net} />
					<section className="panel asset-groups">
						<PanelTitle>資產類別</PanelTitle>
						{groups.map(group => (
							<details key={group.name} className="asset-details">
								<summary>
									<CaretRightIcon size={13} />
									<span>{group.name}</span>
									<strong>{money(total(group.items))}</strong>
								</summary>
								<dl className="amount-list">
									{group.items.map(({ account, balance }) => (
										<div key={account.id}>
											<dt>
												{account.name}
												{account.cost !== undefined &&
													` · 未實現損益 ${signed((balance - account.cost) * rates[account.currency])}`}
											</dt>
											<dd>{money(balance, account.currency)}</dd>
										</div>
									))}
								</dl>
							</details>
						))}
						<details className="asset-details">
							<summary>
								<CaretRightIcon size={13} />
								<span>代墊應收</span>
								<strong>{money(value.receivable)}</strong>
							</summary>
							<a className="text-link" href="#/flows">
								查看代墊與應收 <ArrowRightIcon size={14} />
							</a>
						</details>
						<details className="asset-details">
							<summary>
								<CaretRightIcon size={13} />
								<span>信用卡應付</span>
								<strong>{money(-value.debt)}</strong>
							</summary>
							<dl className="amount-list">
								<div>
									<dt>刷卡保留額</dt>
									<dd>{money(value.reserved)}</dd>
								</div>
							</dl>
						</details>
					</section>
				</div>
			</div>
			<section className="panel institution-list">
				<PanelTitle>依機構與帳戶</PanelTitle>
				{[...banks].map(([id, entries]) => {
					const label = data.sources.find(source => source.id === id)?.name ?? entries[0].account.name;
					return (
						<details
							key={id}
							className="asset-details institution-detail"
							onToggle={event => {
								const expanded = event.currentTarget.open;
								setInstitutionsOpen(ids =>
									expanded ? (ids.includes(id) ? ids : [...ids, id]) : ids.filter(key => key !== id)
								);
							}}
						>
							<summary>
								<CaretRightIcon size={15} />
								<span>
									{label} <Badge>{entries.length} 個項目</Badge>
								</span>
								<strong>{money(total(entries))}</strong>
							</summary>
							<div className="institution-grid">
								<dl className="amount-list">
									{entries.map(({ account, balance }) => (
										<div key={account.id}>
											<dt>
												<a className="text-link" href={`#/ledger?account=${account.id}`}>
													{account.name} <ArrowRightIcon size={14} />
												</a>
											</dt>
											<dd>
												{money(balance, account.currency)}
												{account.currency !== "TWD" && ` · ${money(balance * rates[account.currency])}`}
											</dd>
										</div>
									))}
								</dl>
								{institutionsOpen.includes(id) && (
									<HistoryChart
										data={data}
										title={`${label}餘額變化`}
										balance={total(entries)}
										span={span}
										accountIds={entries.map(entry => entry.account.id)}
									/>
								)}
							</div>
						</details>
					);
				})}
			</section>
		</section>
	);
}
