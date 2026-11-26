import { outstandingAdvances } from "@/features/flows/fundFlows";
import { type ReactNode, useState } from "react";
import {
	assetSummary,
	cashFlow,
	getPayment,
	isFlowTransfer,
	isMealReimbursement,
	money,
	meals,
	rates,
	shortDate,
	standardAmount,
	totals,
	type FundFlow,
	type Transaction,
	type Workspace
} from "@/data/model";
import Chart, { axis, plotColors, plotGrid, tooltip } from "@/features/insights/Chart";
import { Badge, Button, Empty, PanelTitle } from "@/ui/components";
import { dateOffset, duration, inRange, type Period, periodText, usePeriod } from "@/ui/Period";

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

export function AssetHero({ data }: { data: Workspace }) {
	const value = assetSummary(data, outstandingAdvances(data));
	return (
		<section className="asset-hero asset-hero-compact">
			<div className="hero-total">
				<h2>淨資產</h2>
				<strong>{money(value.net)}</strong>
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
			</div>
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
		</section>
	);
}
function buckets(rows: Transaction[], period: Period, today: string) {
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
	const end = period.end > today && period.start <= today ? rows.reduce((max, row) => (row.date > max ? row.date : max), today) : period.end;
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
	const { today } = usePeriod();
	const total = totals(rows, data.accounts, data.flowCases);
	const flow = cashFlow(rows, data.accounts);
	const groups = buckets(rows, period, today).map(group => ({
		...group,
		...totals(group.rows, data.accounts, data.flowCases),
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
						xAxis: {
							...axis,
							type: "category",
							axisLine: { show: true, onZero: true, lineStyle: { color: "#a3b2b8" } },
							axisLabel: { ...axis.axisLabel, showMinLabel: true, showMaxLabel: true },
							data: groups.map(group => group.label)
						},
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
								stack: "收支",
								barMaxWidth: 24,
								data: groups.map(group => group.income),
								itemStyle: { color: palette.income, borderRadius: [3, 3, 0, 0] }
							},
							{
								name: "支出",
								type: "bar",
								stack: "收支",
								barMaxWidth: 24,
								data: groups.map(group => -group.expense),
								itemStyle: { color: palette.expense, borderRadius: [0, 0, 3, 3] }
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
				{Object.entries({ 收入: palette.income, 支出: palette.expense, 現金淨流: palette.cash }).map(([label, color]) => (
					<span key={label}>
						<i style={{ background: color }} />
						{label}
					</span>
				))}
			</div>
			{current && (
				<p className="bucket-detail" role="status">
					{current.label} · 收入 {money(current.income)} · 支出 {money(current.expense)} · 淨流 {signed(current.flow)}
				</p>
			)}
			<details className="calculation-details">
				<summary>統計口徑</summary>
				<p>收支依交易日計入。現金淨流包含信用卡扣款、代墊與回款。本人互轉兩端互抵。</p>
			</details>
		</section>
	);
}

export const expenseRows = (rows: Transaction[], flows: FundFlow[] | undefined) =>
	rows
		.filter(row => row.status === "done" && !row.skip && !isFlowTransfer(row) && !isMealReimbursement(row, flows))
		.flatMap(row => (row.kind === "expense" ? [row] : (row.kind === "advance" || row.kind === "split") && row.own ? [{ ...row, amount: row.own }] : []));
export const incomeRows = (rows: Transaction[]) => rows.filter(row => row.status === "done" && row.kind === "income" && !isFlowTransfer(row));
export function groupRows(rows: Transaction[], data: Workspace, key: (row: Transaction) => string) {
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

export function BreakdownTree({ title, data, rows, footer }: { title: string; data: Workspace; rows: Transaction[]; footer?: ReactNode }) {
	const [selected, select] = useState("");
	const categories = groupRows(rows, data, row => row.category ?? "其他");
	const current = categories.find(group => group.name === selected);
	const nodes = current ? groupRows(current.rows, data, row => row.name) : categories;
	return (
		<section className="panel chart-panel">
			<div className="panel-title">
				<div className="treemap-heading">
					{current && (
						<Button variant="quiet" aria-label={`返回${title}`} onClick={() => select("")}>
							←
						</Button>
					)}
					<h2>{current?.name ?? title}</h2>
				</div>
				<strong>{money(nodes.reduce((sum, item) => sum + item.value, 0))}</strong>
			</div>
			{nodes.length ? (
				<>
					<Chart
						key={current?.name ?? "categories"}
						className="treemap-chart"
						label={current ? `${current.name}明細圖` : title}
						onSelect={current ? undefined : name => select(name)}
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
									data: nodes.map(({ name, value }) => ({ name, value }))
								}
							]
						}}
					/>
					{current ? (
						<div className="panel-inner">
							<dl className="amount-list">
								{nodes.map(item => (
									<div key={item.name}>
										<dt>
											{item.name} · {item.rows.length} 筆
										</dt>
										<dd>{money(item.value)}</dd>
									</div>
								))}
							</dl>
						</div>
					) : (
						<div className="breakdown-buttons">
							{nodes.map(item => (
								<button type="button" className="btn btn-ghost btn-sm" key={item.name} onClick={() => select(item.name)}>
									{item.name}
								</button>
							))}
						</div>
					)}
				</>
			) : (
				<Empty text="此期間沒有符合的交易" />
			)}
			{footer && <div className="chart-footer">{footer}</div>}
		</section>
	);
}

export function BreakdownPie({ title, data, rows, payment = false, alternate }: { title: string; data: Workspace; rows: Transaction[]; payment?: boolean; alternate?: Transaction[] }) {
	const [direction, setDirection] = useState<"expense" | "income">("expense");
	const [mode, setMode] = useState<"channel" | "source">("channel");
	const groups = groupRows(direction === "income" && alternate ? alternate : rows, data, row => (payment ? getPayment(row, data.accounts, data.rules)[mode] : (row.category ?? "其他")));
	const total = groups.reduce((sum, group) => sum + group.value, 0);
	return (
		<section className="panel chart-panel">
			<PanelTitle
				actions={
					alternate ? (
						<div className="segmented">
							<button type="button" aria-pressed={direction === "expense"} onClick={() => setDirection("expense")}>
								支出
							</button>
							<button type="button" aria-pressed={direction === "income"} onClick={() => setDirection("income")}>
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

export function MealPanel({ data, rows, period, edit }: { data: Workspace; rows: Transaction[]; period: Period; edit?: boolean }) {
	const groups = new Map<string, number>();
	for (const row of expenseRows(rows, data.flowCases)) {
		if (!row.meal) continue;
		const key = `${row.date}/${row.meal}`;
		groups.set(key, (groups.get(key) ?? 0) + standardAmount(row, data.accounts));
	}
	const trackedDates = [...new Set([...groups.keys()].map(key => key.split("/")[0]))].sort();
	const dates = trackedDates.length ? Array.from({ length: duration({ start: trackedDates[0], end: trackedDates.at(-1)! }) }, (_, i) => dateOffset(trackedDates[0], i)) : [];
	const daily = dates.map(date => meals.reduce((sum, meal) => sum + (groups.get(`${date}/${meal}`) ?? 0), 0));
	const [picked, setPicked] = useState<number>();
	const mealColors = ["#608f89", "#687e55", "#b57a61", "#6f7fa0", "#b09252"];
	const series = meals.map(name => ({
		name,
		values: dates.map(date => groups.get(`${date}/${name}`) ?? null)
	}));
	const missing = data.transactions.filter(row => row.status === "pending" && row.review === "meal" && inRange(row.date, period));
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
							<span>{present.length ? `${money(Math.min(...present))}–${money(Math.max(...present))} · ${present.length} 餐` : "無紀錄"}</span>
						</div>
					);
				})}
			</div>
			{dates.length > 0 && (
				<Chart
					label="餐費堆疊面積圖"
					onSelect={(_, index) => setPicked(index)}
					className="short-chart"
					option={{
						color: mealColors,
						grid: plotGrid,
						tooltip: {
							...tooltip,
							trigger: "axis",
							valueFormatter: value => (value == null ? "—" : money(Number(value)))
						},
						xAxis: { ...axis, type: "category", data: dates.map(shortDate) },
						yAxis: { ...axis, type: "value" },
						series: [
							...series.map(({ name, values }, index) => ({
								name,
								type: "line" as const,
								data: values.map(value => value ?? 0),
								stack: "每日餐費",
								showSymbol: false,
								lineStyle: { width: 1 },
								areaStyle: { opacity: 0.82 },
								itemStyle: { color: mealColors[index] }
							})),
							{
								name: "每日合計",
								type: "line",
								data: daily,
								z: 5,
								showSymbol: false,
								lineStyle: { width: 1, color: "#283d4a" },
								itemStyle: { color: "#283d4a" }
							}
						]
					}}
				/>
			)}
			{dates.length > 0 && (
				<div className="chart-legend meal-legend">
					{meals.map((meal, index) => (
						<span key={meal}>
							<i style={{ background: mealColors[index] }} />
							{meal}
						</span>
					))}
					{picked != null && dates[picked] && (
						<strong role="status">
							{shortDate(dates[picked])} 合計 {money(daily[picked])}
						</strong>
					)}
				</div>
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
									處理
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
			<PanelTitle>大四畢業存款目標</PanelTitle>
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

function HistoryChart({ data, title, balance, span, accountIds }: { data: Workspace; title: string; balance: number; span: "month" | "year"; accountIds?: string[] }) {
	const { today } = usePeriod();
	const steps = span === "month" ? 7 : 12;
	const stride = span === "month" ? 5 : 30;
	const dates = Array.from({ length: steps }, (_, i) => dateOffset(today, -(steps - 1 - i) * stride));
	const values = dates.map(date => {
		const later = data.transactions.filter(row => row.date > date && row.date <= today && row.status === "done" && !row.skip && !isFlowTransfer(row));
		const delta = accountIds
			? later.reduce((sum, row) => {
					const direct = accountIds.includes(row.account) ? standardAmount(row, data.accounts) * (row.kind === "income" || row.kind === "repayment" ? 1 : -1) : 0;
					const incoming = row.peer && accountIds.includes(row.peer.account) ? row.peer.amount * rates[data.accounts.find(account => account.id === row.peer?.account)?.currency ?? "TWD"] : 0;
					return sum + direct + incoming;
				}, 0)
			: totals(later, data.accounts, data.flowCases).net;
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
						formatter: (value: number) => (Math.abs(value) >= 1000 ? `${Math.round(value / 1000)}k` : String(value))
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

const institutionMarks = new Map([
	["cathay", "cathy.svg"],
	["line", "linebank.svg"],
	["ipass", "ipass.svg"],
	["wise", "wise.svg"],
	["taishin", "taishin.svg"],
	["chinatrust", "chinatrust.svg"],
	["post", "post.svg"],
	["jkpay", "jkpay.svg"],
	["paypal", "paypal.svg"],
	["etherfi", "etherfi.svg"]
]);

export function AssetSection({ data }: { data: Workspace }) {
	const [institutionsOpen, setInstitutionsOpen] = useState<string[]>([]);
	const value = assetSummary(data, outstandingAdvances(data));
	const banks = new Map<string, typeof value.tracked>();
	for (const entry of value.tracked) {
		const id = entry.account.source ?? entry.account.id;
		banks.set(id, [...(banks.get(id) ?? []), entry]);
	}
	const total = (entries: typeof value.tracked) => entries.reduce((sum, { account, balance }) => sum + balance * rates[account.currency], 0);
	return (
		<section className="asset-section" id="asset-section" tabIndex={-1}>
			<div className="section-heading">
				<h2>資產與帳戶</h2>
				<a className="text-link" href="#/accounts">
					帳戶清冊
				</a>
			</div>
			<GoalPanel net={value.net} />
			<section className="panel institution-list">
				<PanelTitle>機構與帳戶</PanelTitle>
				{[...banks].map(([id, entries]) => {
					const label = data.sources.find(source => source.id === id)?.name ?? entries[0].account.name;
					const mark = institutionMarks.get(id);
					return (
						<details
							key={id}
							className="asset-details institution-detail"
							onToggle={event => {
								const expanded = event.currentTarget.open;
								setInstitutionsOpen(ids => (expanded ? (ids.includes(id) ? ids : [...ids, id]) : ids.filter(key => key !== id)));
							}}
						>
							<summary>
								<span aria-hidden="true" className="details-caret">
									▸
								</span>
								<span className="institution-name">
									{mark && <img className="institution-mark" src={`/institutions/${mark}`} alt="" width="22" height="22" />}
									<span>{label}</span>
									<Badge>{entries.length} 個項目</Badge>
								</span>
								<strong>{entries.every(entry => entry.account.balanceKnown === false) ? "—" : money(total(entries))}</strong>
							</summary>
							<div className="institution-grid">
								<dl className="amount-list">
									{entries.map(({ account, balance }) => (
										<div key={account.id}>
											<dt>
												<a className="text-link" href={`#/ledger?account=${account.id}`}>
													{account.name}
												</a>
											</dt>
											<dd>
												{account.balanceKnown === false ? "—" : money(balance, account.currency)}
												{account.balanceKnown !== false && account.currency !== "TWD" && ` · ${money(balance * rates[account.currency])}`}
											</dd>
										</div>
									))}
								</dl>
								{institutionsOpen.includes(id) && entries.some(entry => entry.account.balanceKnown !== false) && (
									<HistoryChart data={data} title={`${label}餘額變化`} balance={total(entries)} span="month" accountIds={entries.map(entry => entry.account.id)} />
								)}
							</div>
						</details>
					);
				})}
			</section>
		</section>
	);
}
