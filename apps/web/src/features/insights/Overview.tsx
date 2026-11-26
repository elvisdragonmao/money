import { flowsFor } from "@em-money/core/fundFlows";
import { recognitionGaps, reviewGroup } from "@/features/review/reviewQueue";
import { type Workspace } from "@em-money/core/model";
import { AssetHero, AssetSection, BreakdownPie, BreakdownTree, expenseRows, incomeRows, MealPanel, TrendPanel } from "@/features/insights/FinancialPanels";
import { Button, PageHead, PanelTitle } from "@/ui/components";
import { inRange, PeriodPicker, usePeriod } from "@/ui/Period";

export default function Overview({ data, add }: { data: Workspace; add: () => void }) {
	const { period } = usePeriod();
	const rows = data.transactions.filter(row => inRange(row.date, period));
	const expense = expenseRows(rows, data.flowCases);
	const income = incomeRows(rows);
	const flows = flowsFor(data);
	const queue = rows.filter(row => row.status !== "done" || row.review).map(row => reviewGroup(row, recognitionGaps(row, flows)));
	const keys = [
		{ key: "todo", label: "待處理" },
		{ key: "audit", label: "待審核" },
		{ key: "done", label: "已處理" },
		{ key: "missing", label: "缺少餐次" },
		{ key: "waiting", label: "等待入帳" }
	] as const;
	return (
		<>
			<PageHead title="財務總覽">
				<PeriodPicker />
				<Button variant="primary" onClick={add}>
					新增記錄
				</Button>
			</PageHead>
			<div className="overview-hero-grid">
				<AssetHero data={data} />
				<TrendPanel key={period.start + period.end} data={data} rows={rows} period={period} />
			</div>
			<section className="panel queue-overview">
				<PanelTitle
					actions={
						<a className="text-link" href="#/review">
							開啟待核對
						</a>
					}
				>
					需要處理
				</PanelTitle>
				<div className="queue-cards">
					{keys.map(item => (
						<a href={`#/review?view=${item.key}`} key={item.key}>
							<span>{item.label}</span>
							<strong>{queue.filter(group => group === item.key).length}</strong>
							<span>{item.key === "missing" ? "餐" : "筆"}</span>
						</a>
					))}
				</div>
			</section>
			<div className="overview-pair">
				<BreakdownTree
					title="花費與商家"
					data={data}
					rows={expense}
					footer={
						<a className="btn control" href="#/analysis">
							透視 <span aria-hidden="true">→</span>
						</a>
					}
				/>
				<BreakdownTree title="收入來源" data={data} rows={income} />
			</div>
			<div className="overview-pair">
				<BreakdownPie title="花費分類" data={data} rows={expense} />
				<BreakdownPie title="消費方式" data={data} rows={expense} payment />
			</div>
			<MealPanel data={data} rows={rows} period={period} edit />
			<AssetSection data={data} />
		</>
	);
}
