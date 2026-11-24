import { DEMO_DAY, money, standardAmount, totals, type Workspace } from "@/data/model";
import {
	BreakdownPie,
	BreakdownTree,
	expenseRows,
	incomeRows,
	MealPanel,
	TrendPanel
} from "@/features/insights/FinancialPanels";
import { PageHead } from "@/ui/components";
import { inRange, PeriodPicker, preset, usePeriod } from "@/ui/Period";

export default function Analysis({ data }: { data: Workspace }) {
	const { period, setPeriod } = usePeriod();
	const rows = data.transactions.filter(row => inRange(row.date, period));
	const summary = totals(rows, data.accounts);
	const waiting = rows
		.filter(row => row.status === "waiting" && row.reserved)
		.reduce((sum, row) => sum + standardAmount(row, data.accounts), 0);
	const rebates = rows
		.filter(row => row.kind === "income" && row.category === "信用卡回饋" && row.status === "done")
		.reduce((sum, row) => sum + standardAmount(row, data.accounts), 0);
	const income = incomeRows(rows);
	const expense = expenseRows(rows);
	return (
		<>
			<PageHead title="收支分析">
				<PeriodPicker />
			</PageHead>
			<div className="period-bar">
				<div className="segmented" aria-label="統計期間">
					{(
						[
							["day", "單日"],
							["week", "本週"],
							["month", "本月"]
						] as const
					).map(([mode, label]) => (
						<button
							key={mode}
							type="button"
							aria-pressed={period.mode === mode}
							onClick={() => setPeriod(preset(mode, DEMO_DAY))}
						>
							{label}
						</button>
					))}
				</div>
			</div>
			<div className="stat-grid three">
				<section className="stat-card">
					<span>已確認支出</span>
					<strong>{money(summary.expense)}</strong>
					<p>待入帳刷卡 {money(waiting)}</p>
				</section>
				<section className="stat-card">
					<span>本期收入</span>
					<strong>{money(summary.income)}</strong>
					<p>信用卡回饋 {money(rebates)}</p>
				</section>
				<section className="stat-card stat-marked">
					<span>收支差額</span>
					<strong>{money(summary.net)}</strong>
				</section>
			</div>
			<div className="overview-pair">
				<TrendPanel key={period.start + period.end} data={data} rows={rows} period={period} />
				<BreakdownPie title="分類占比" data={data} rows={expense} alternate={income} />
			</div>
			<div className="overview-pair">
				<BreakdownTree title="花在哪裡" data={data} rows={expense} />
				<BreakdownTree title="收入來源" data={data} rows={income} />
			</div>
			<MealPanel data={data} rows={rows} period={period} edit />
		</>
	);
}
