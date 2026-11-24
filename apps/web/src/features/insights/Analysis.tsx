import { ArrowDownLeftIcon, ArrowUpRightIcon, ForkKnifeIcon, TrendUpIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { DEMO_DAY, meals, money, shortDate, standardAmount, totals, type Workspace } from "@/data/model";
import Chart, { axis, plotColors, plotGrid, tooltip } from "@/features/insights/Chart";
import { Badge, Empty, Field, Glyph, PageHead, PanelTitle } from "@/ui/components";

const periodLabels = { day: "單日", week: "近一週", month: "當月", custom: "自訂" };
type Period = keyof typeof periodLabels;
function previousDay(end: string, offset: number) {
	const date = new Date(`${end}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() - offset);
	return date.toISOString().slice(0, 10);
}
function median(values: number[]) {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return !sorted.length ? 0 : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export default function Analysis({ data }: { data: Workspace }) {
	const [period, setPeriod] = useState<Period>("month");
	const [anchor, setAnchor] = useState(DEMO_DAY);
	const [custom, setCustom] = useState("2026-11-01");
	const [section, setSection] = useState<"expense" | "income">("expense");
	const end = anchor || DEMO_DAY;
	const start =
		period === "day"
			? end
			: period === "week"
				? previousDay(end, 6)
				: period === "month"
					? `${end.slice(0, 7)}-01`
					: custom || end;
	const recognized = data.transactions.filter(
		row => row.status === "done" && !row.skip && row.date >= start && row.date <= end
	);
	const summary = totals(recognized, data.accounts);
	const byCategory = new Map<string, number>();
	const byDate = new Map<string, { income: number; expense: number }>();
	for (const row of recognized) {
		const isOut = row.kind === "expense" || row.kind === "advance";
		const amount =
			row.kind === "advance"
				? standardAmount({ ...row, amount: row.own ?? 0 }, data.accounts)
				: standardAmount(row, data.accounts);
		if (row.kind !== "income" && !isOut) continue;
		const daily = byDate.get(row.date) ?? { income: 0, expense: 0 };
		daily[isOut ? "expense" : "income"] += amount;
		byDate.set(row.date, daily);
		if ((section === "income" && !isOut) || (section === "expense" && isOut && amount)) {
			const label = row.category ?? "其他";
			byCategory.set(label, (byCategory.get(label) ?? 0) + amount);
		}
	}
	const breakdown = [...byCategory].sort((a, b) => b[1] - a[1]);
	const chartPoints = [...byDate].sort(([a], [b]) => a.localeCompare(b));
	const food = recognized.filter(row => row.category === "餐飲" && row.kind === "expense");
	const gaps = data.transactions.filter(
		row => row.review === "meal" && row.status === "pending" && row.date >= start && row.date <= end
	);
	return (
		<>
			<PageHead title="收支分析" description="依已核對交易日計算收入、支出與餐費。" />
			<div className="period-bar">
				<div className="segmented" aria-label="統計期間">
					{Object.entries(periodLabels).map(([key, label]) => (
						<button
							key={key}
							type="button"
							aria-pressed={period === key}
							onClick={() => setPeriod(key as Period)}
						>
							{label}
						</button>
					))}
				</div>
				{period === "custom" && (
					<Field label="從">
						<input
							className="input field-control"
							type="date"
							value={custom}
							max={end}
							onChange={event => setCustom(event.target.value)}
						/>
					</Field>
				)}
				<Field label={period === "day" ? "日期" : "截至"}>
					<input
						className="input field-control"
						type="date"
						value={anchor}
						min={period === "custom" ? custom : undefined}
						onChange={event => setAnchor(event.target.value)}
					/>
				</Field>
				<span className="period-value">
					{start === end ? shortDate(end) : `${shortDate(start)} – ${shortDate(end)}`}
				</span>
			</div>
			<div className="stat-grid three">
				{(
					[
						["收入", summary.income, ArrowDownLeftIcon, "green"],
						["支出", summary.expense, ArrowUpRightIcon, "purple"],
						["結餘", summary.net, TrendUpIcon, "lime"]
					] as const
				).map(([label, value, Icon, tone]) => (
					<section className="stat-card" key={label}>
						<div className="stat-label">
							<Glyph tone={tone}>
								<Icon size={18} />
							</Glyph>
							{label}
						</div>
						<strong>{money(value)}</strong>
					</section>
				))}
			</div>
			<div className="insight-grid analysis-grid">
				<section className="panel chart-panel">
					<PanelTitle
						actions={
							<div className="chart-legend">
								<span>
									<i style={{ background: "#d9f6a7" }} />
									收入
								</span>
								<span>
									<i style={{ background: "#a99ce7" }} />
									支出
								</span>
							</div>
						}
					>
						每日收支
					</PanelTitle>
					{chartPoints.length ? (
						<Chart
							label="期間每日收支柱狀圖"
							option={{
								grid: plotGrid,
								tooltip: { ...tooltip, trigger: "axis", valueFormatter: value => money(Number(value)) },
								xAxis: { ...axis, type: "category", data: chartPoints.map(([date]) => shortDate(date)) },
								yAxis: {
									...axis,
									type: "value",
									axisLabel: {
										...axis.axisLabel,
										formatter: (value: number) => (value >= 1000 ? `${value / 1000}k` : String(value))
									}
								},
								series: [
									{
										name: "收入",
										type: "bar",
										barMaxWidth: 20,
										data: chartPoints.map(([, value]) => value.income),
										itemStyle: { color: "#d9f6a7", borderRadius: [4, 4, 0, 0] }
									},
									{
										name: "支出",
										type: "bar",
										barMaxWidth: 20,
										data: chartPoints.map(([, value]) => value.expense),
										itemStyle: { color: "#a99ce7", borderRadius: [4, 4, 0, 0] }
									}
								]
							}}
						/>
					) : (
						<Empty text="此期間沒有已核對交易" />
					)}
				</section>
				<section className="panel chart-panel">
					<PanelTitle
						actions={
							<div className="segmented">
								<button
									type="button"
									aria-pressed={section === "expense"}
									onClick={() => setSection("expense")}
								>
									支出
								</button>
								<button
									type="button"
									aria-pressed={section === "income"}
									onClick={() => setSection("income")}
								>
									收入
								</button>
							</div>
						}
					>
						分類占比
					</PanelTitle>
					{breakdown.length ? (
						<div className="donut-layout">
							<Chart
								className="donut"
								label="各分類金額環形圖"
								option={{
									tooltip: { ...tooltip, trigger: "item", valueFormatter: value => money(Number(value)) },
									color: plotColors,
									series: [
										{
											type: "pie",
											radius: ["62%", "87%"],
											label: { show: false },
											itemStyle: { borderColor: "#1c1c22", borderWidth: 3, borderRadius: 4 },
											data: breakdown.map(([name, value]) => ({ name, value }))
										}
									]
								}}
							/>
							<ul className="donut-legend">
								{breakdown.map(([name, value], index) => (
									<li key={name}>
										<i style={{ background: plotColors[index] }} />
										<span>{name}</span>
										<strong>{money(value)}</strong>
									</li>
								))}
							</ul>
						</div>
					) : (
						<Empty text={section === "expense" ? "此期間無支出" : "此期間無收入"} />
					)}
				</section>
			</div>
			<section className="panel meals-panel">
				<PanelTitle
					actions={
						gaps.length > 0 && (
							<a className="text-link" href="#/review">
								<Badge tone="amber">{gaps.length} 筆餐費缺漏</Badge>
							</a>
						)
					}
				>
					餐費分析
				</PanelTitle>
				<div className="meal-grid">
					{meals.map(meal => {
						const selected = food
							.filter(row => row.meal === meal)
							.map(row => standardAmount(row, data.accounts));
						return (
							<div className="meal-stat" key={meal}>
								<div>
									<ForkKnifeIcon size={17} />
									{meal}
								</div>
								<strong>{selected.length ? money(median(selected)) : "—"}</strong>
								<span>中位數 · {selected.length} 筆</span>
							</div>
						);
					})}
				</div>
			</section>
		</>
	);
}
