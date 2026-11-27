import { ArrowLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { categoryNames } from "@em-money/core/categories";
import { money, shortDate, standardAmount, type Workspace } from "@em-money/core/model";
import Chart, { axis, plotGrid, tooltip } from "@/features/insights/Chart";
import MealCalendar from "@/features/insights/MealCalendar";
import { merchantName } from "@em-money/core/analysis";
import { expenseRows, groupRows } from "@/features/insights/FinancialPanels";
import { Empty, PageHead, PanelTitle, Table } from "@/ui/components";
import { dateOffset, duration, inRange, PeriodPicker, usePeriod } from "@/ui/Period";

const colors = ["#386355", "#3f6382", "#826247", "#675775", "#7b574b", "#536a40", "#577177", "#695775", "#627078", "#7c8795"];
const categoryOf = (row: { category?: string }) => row.category ?? "其他";
/** A stable colour per category, following the ledger's category order. */
const colorFor = (names: string[], name: string) => (names.includes(name) ? colors[names.indexOf(name) % colors.length] : colors.at(-1));
function percentage(part: number, total: number) {
	const share = total ? (part / total) * 100 : 0;
	return share > 0 && share < 0.1 ? "<0.1%" : `${share.toFixed(1)}%`;
}
const amountAxis = {
	...axis,
	type: "value",
	axisLabel: { ...axis.axisLabel, formatter: (value: number) => (value >= 1000 ? `${value / 1000}k` : String(value)) }
} as const;

export default function SpendingAnalysis({ data }: { data: Workspace }) {
	const colorOf = (name: string) => colorFor(categoryNames(data), name);
	const { period } = usePeriod();
	const [filter, setFilter] = useState("");
	const [grain, setGrain] = useState<"day" | "month">();
	const resolution = grain ?? (duration(period) > 45 ? "month" : "day");
	const rows = expenseRows(
		data.transactions.filter(row => inRange(row.date, period) && row.amount > 0),
		data.flowCases
	);
	const groups = groupRows(rows, data, categoryOf);
	const total = groups.reduce((sum, group) => sum + group.value, 0);
	const active = groups.find(item => item.name === filter);
	const merchants = (group: (typeof groups)[number]) => groupRows(group.rows, data, row => merchantName(row, data.rules));
	const shown = active ? merchants(active) : groups;
	const trend = active ? [active] : groups;

	const start = resolution === "day" ? period.start : `${period.start.slice(0, 7)}-01`;
	const end = resolution === "day" ? period.end : `${period.end.slice(0, 7)}-01`;
	const dates: string[] = [];
	for (let date = start; date <= end;) {
		dates.push(date);
		if (date === end) break;
		date = dateOffset(date, resolution === "day" ? 1 : 32).replace(/^(\d{4}-\d{2})-\d{2}$/, resolution === "day" ? "$&" : "$1-01");
	}
	const zoom = dates.length > 45;
	return (
		<div className="spending-analysis">
			<PageHead title="消費分析">
				<PeriodPicker />
			</PageHead>
			<section className="panel chart-panel" aria-label="花費組成">
				<PanelTitle actions={<strong>{money(active?.value ?? total)}</strong>}>
					{active ? (
						<button type="button" className="text-link" onClick={() => setFilter("")}>
							花費組成
						</button>
					) : (
						"花費組成"
					)}
					{active && (
						<>
							<CaretRightIcon size={14} aria-hidden="true" />
							{active.name}
						</>
					)}
				</PanelTitle>
				{shown.length ? (
					<>
						<Chart
							key={`${period.start}/${period.end}/${active?.name ?? ""}`}
							className="analysis-treemap"
							label={active ? `${active.name}商家矩形樹圖` : "花費比例矩形樹圖"}
							onSelect={active ? undefined : (name, _, path) => setFilter(path?.[1]?.name ?? name)}
							option={{
								tooltip: { ...tooltip, trigger: "item", valueFormatter: value => `${money(Number(value))} · ${percentage(Number(value), active?.value ?? total)}` },
								series: [
									{
										type: "treemap",
										data: active
											? shown.map(item => ({ name: item.name, value: item.value, itemStyle: { color: colorOf(active.name) } }))
											: groups.map(group => ({
													name: group.name,
													value: group.value,
													itemStyle: { color: colorOf(group.name), borderColor: colorOf(group.name) },
													children: merchants(group).map((item, index) => ({
														name: item.name,
														value: item.value,
														itemStyle: { color: colorOf(group.name), opacity: Math.max(0.78, 1 - index * 0.038) }
													}))
												})),
										roam: false,
										nodeClick: false,
										breadcrumb: { show: false },
										left: 0,
										right: 0,
										top: 0,
										bottom: 0,
										visibleMin: 8,
										childrenVisibleMin: 650,
										upperLabel: {
											show: !active,
											height: 26,
											color: "#fff",
											padding: [0, 7],
											overflow: "truncate",
											formatter: ({ name, value }) => `${name}  ${percentage(Number(value), total)}`
										},
										label: { show: true, color: "#fff", overflow: "truncate", padding: 4, formatter: "{b}" },
										itemStyle: { borderColor: "rgba(255, 255, 255, 0.28)", borderWidth: 1, gapWidth: 2, borderRadius: 4 },
										levels: [{ upperLabel: { show: false }, itemStyle: { borderWidth: 0, gapWidth: 4 } }, { itemStyle: { gapWidth: 2, borderWidth: 1 } }]
									}
								]
							}}
						/>
						<div className="table-scroll">
							<Table className="analysis-table">
								<thead>
									<tr>
										<th scope="col">{active ? "商家" : "分類"}</th>
										<th scope="col" className="numeric-col">
											筆數
										</th>
										<th scope="col" className="numeric-col">
											金額
										</th>
										<th scope="col" className="numeric-col">
											占比
										</th>
									</tr>
								</thead>
								<tbody>
									{shown.map(item => (
										// The whole row opens the category; the button inside keeps it reachable by keyboard.
										<tr key={item.name} className={active ? undefined : "analysis-row-link"} onClick={active ? undefined : () => setFilter(item.name)}>
											<th scope="row">
												{active ? (
													item.name
												) : (
													<button className="analysis-category" type="button" onClick={() => setFilter(item.name)}>
														<i style={{ background: colorOf(item.name) }} aria-hidden="true" />
														{item.name}
														<CaretRightIcon size={14} aria-hidden="true" />
													</button>
												)}
											</th>
											<td className="numeric-col">{item.rows.length}</td>
											<td className="numeric-col">{money(item.value)}</td>
											<td className="numeric-col">{percentage(item.value, active?.value ?? total)}</td>
										</tr>
									))}
								</tbody>
							</Table>
						</div>
					</>
				) : (
					<Empty text="此期間沒有支出" />
				)}
			</section>
			<section className="panel chart-panel">
				<PanelTitle
					actions={
						<div className="segmented" aria-label="趨勢統計間隔">
							<button type="button" aria-pressed={resolution === "day"} onClick={() => setGrain("day")}>
								每日
							</button>
							<button type="button" aria-pressed={resolution === "month"} onClick={() => setGrain("month")}>
								每月
							</button>
						</div>
					}
				>
					{active ? `${active.name}支出趨勢` : "分類支出趨勢"}
				</PanelTitle>
				{trend.length ? (
					<>
						<Chart
							className="analysis-trend"
							label={`${resolution === "day" ? "每日" : "每月"}分類支出趨勢圖`}
							option={{
								grid: { ...plotGrid, top: 13, bottom: zoom ? 59 : 31 },
								tooltip: { ...tooltip, trigger: "axis", valueFormatter: value => money(Number(value)) },
								xAxis: {
									...axis,
									type: "category",
									data: dates.map(date => (resolution === "day" ? shortDate(date) : date.slice(0, 7).replace("-", "/"))),
									axisLabel: { ...axis.axisLabel, hideOverlap: true }
								},
								yAxis: amountAxis,
								dataZoom: zoom ? [{ type: "slider", startValue: Math.max(0, dates.length - 45), endValue: dates.length - 1, bottom: 5, height: 18 }] : undefined,
								series: trend.map(group => {
									const sums = new Map<string, number>();
									for (const row of group.rows) {
										const key = resolution === "day" ? row.date : `${row.date.slice(0, 7)}-01`;
										sums.set(key, (sums.get(key) ?? 0) + standardAmount(row, data.accounts));
									}
									return {
										name: group.name,
										type: "line",
										data: dates.map(date => sums.get(date) ?? 0),
										showSymbol: dates.length < 15,
										symbolSize: 7,
										itemStyle: { color: colorOf(group.name) },
										lineStyle: { width: 2 },
										emphasis: { focus: "series" }
									};
								})
							}}
						/>
						<div className="chart-legend">
							{trend.map(group => (
								<span key={group.name}>
									<i style={{ background: colorOf(group.name) }} />
									{group.name}
								</span>
							))}
						</div>
					</>
				) : (
					<Empty text="此期間沒有支出趨勢" />
				)}
			</section>
			<MealCalendar data={data} />
		</div>
	);
}
