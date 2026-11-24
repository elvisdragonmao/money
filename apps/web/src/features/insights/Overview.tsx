import {
	ArrowDownLeftIcon,
	ArrowRightIcon,
	ArrowUpRightIcon,
	ChartLineUpIcon,
	ClipboardTextIcon,
	TargetIcon,
	WalletIcon
} from "@phosphor-icons/react";
import { useState } from "react";
import { balanceFor, DEMO_DAY, money, outstanding, rates, totals, type Workspace } from "@/data/model";
import Chart, { axis, plotGrid, tooltip } from "@/features/insights/Chart";
import { AccountName, AddButton, Badge, Glyph, PageHead, PanelTitle } from "@/ui/components";

export default function Overview({ data, add }: { data: Workspace; add: () => void }) {
	const [range, setRange] = useState(3);
	const { accounts, transactions } = data;
	const tracked = accounts.map(account => ({ account, balance: balanceFor(account, transactions) }));
	const pending = transactions.filter(row => row.status === "pending").length;
	const receivable = transactions
		.filter(row => row.kind === "advance" && row.status === "done")
		.reduce(
			(sum, row) =>
				sum +
				outstanding(transactions, row) *
					rates[accounts.find(account => account.id === row.account)?.currency ?? "TWD"],
			0
		);
	const netAssets = tracked.reduce(
		(sum, item) => sum + item.balance * rates[item.account.currency],
		receivable
	);
	const dataMonths = Array.from({ length: range }, (_, index) => {
		const date = new Date(`${DEMO_DAY}T00:00:00Z`);
		date.setUTCMonth(date.getUTCMonth() - range + 1 + index);
		const month = date.toISOString().slice(0, 7);
		return {
			month,
			...totals(
				transactions.filter(row => row.date.startsWith(month)),
				accounts
			)
		};
	});
	const { income, expense, net } = dataMonths.at(-1)!;
	const target = 1_000_000;
	const percent = Math.max(0, Math.min(100, (netAssets / target) * 100));
	return (
		<>
			<PageHead title="財務總覽" description="掌握淨資產、本月收支與儲蓄進度。">
				<AddButton onClick={add} />
			</PageHead>
			<div className="stat-grid four">
				{[
					{
						label: "淨資產",
						value: netAssets,
						icon: WalletIcon,
						tone: "lime",
						context: "含投資與代墊應收，扣除卡款"
					},
					{
						label: "本月收入",
						value: income,
						icon: ArrowDownLeftIcon,
						tone: "green",
						context: "依已核對交易日"
					},
					{
						label: "本月支出",
						value: expense,
						icon: ArrowUpRightIcon,
						tone: "purple",
						context: "含代墊中的個人自付"
					},
					{ label: "本月結餘", value: net, icon: ChartLineUpIcon, tone: "blue", context: "收入減支出" }
				].map(({ label, value, icon: Icon, tone, context }) => (
					<section className={`stat-card ${tone === "lime" ? "stat-marked" : ""}`} key={label}>
						<div className="stat-label">
							<Glyph tone={tone}>
								<Icon size={18} />
							</Glyph>
							{label}
						</div>
						<strong>{money(value)}</strong>
						<p>{context}</p>
					</section>
				))}
			</div>
			<div className="insight-grid">
				<section className="panel chart-panel">
					<PanelTitle
						actions={
							<div className="segmented" aria-label="圖表期間">
								{[3, 6].map(item => (
									<button
										type="button"
										key={item}
										aria-pressed={range === item}
										onClick={() => setRange(item)}
									>
										近 {item} 月
									</button>
								))}
							</div>
						}
					>
						收支趨勢
					</PanelTitle>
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
					<Chart
						label="各月收入與支出折線圖"
						option={{
							grid: plotGrid,
							tooltip: { ...tooltip, trigger: "axis", valueFormatter: value => money(Number(value)) },
							xAxis: {
								...axis,
								type: "category",
								boundaryGap: false,
								data: dataMonths.map(row => `${Number(row.month.slice(5))} 月`)
							},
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
									type: "line",
									data: dataMonths.map(row => row.income),
									smooth: 0.28,
									symbolSize: 7,
									itemStyle: { color: "#d9f6a7" },
									lineStyle: { width: 2.5 },
									areaStyle: {
										color: {
											type: "linear",
											x: 0,
											y: 0,
											x2: 0,
											y2: 1,
											colorStops: [
												{ offset: 0, color: "#b2d27f37" },
												{ offset: 1, color: "#b2d27f03" }
											]
										}
									}
								},
								{
									name: "支出",
									type: "line",
									data: dataMonths.map(row => row.expense),
									smooth: 0.28,
									symbolSize: 6,
									itemStyle: { color: "#a99ce7" },
									lineStyle: { width: 2 }
								}
							]
						}}
					/>
					<a className="panel-link" href="#/analysis">
						查看收支分析 <ArrowRightIcon size={16} />
					</a>
				</section>
				<div className="stack">
					<section className="panel inset-panel review-call">
						<Glyph tone="lime">
							<ClipboardTextIcon size={21} />
						</Glyph>
						<div>
							<h2>每日核對</h2>
							<p>{pending ? `${pending} 筆記錄待確認` : "目前全部核對完成"}</p>
						</div>
						<a className="btn control control-primary" href="#/review">
							前往核對 <ArrowRightIcon size={16} />
						</a>
					</section>
					<section className="panel inset-panel goal-panel">
						<PanelTitle
							actions={
								<Glyph tone="lime">
									<TargetIcon size={20} />
								</Glyph>
							}
						>
							儲蓄目標
						</PanelTitle>
						<strong>{money(netAssets)}</strong>
						<p>目標 {money(target)}</p>
						<progress
							className="progress progress-primary"
							value={percent}
							max="100"
							aria-label="儲蓄目標進度"
						/>
						<div className="goal-footer">
							<span>{percent.toFixed(1)}%</span>
							<span>{netAssets >= target ? "已達標" : `距目標 ${money(target - netAssets)}`}</span>
						</div>
					</section>
				</div>
			</div>
			<section className="panel account-preview">
				<PanelTitle
					actions={
						<a className="text-link" href="#/accounts">
							查看全部帳戶 <ArrowRightIcon size={16} />
						</a>
					}
				>
					帳戶餘額
				</PanelTitle>
				<div>
					{tracked.slice(0, 4).map(({ account, balance }) => (
						<a key={account.id} href={`#/ledger?account=${account.id}`}>
							<AccountName account={account} />
							<strong>{money(balance, account.currency)}</strong>
							{account.currency !== "TWD" && <Badge>{account.currency}</Badge>}
						</a>
					))}
				</div>
			</section>
		</>
	);
}
