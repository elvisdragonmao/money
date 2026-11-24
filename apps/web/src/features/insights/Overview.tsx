import { ArrowRightIcon } from "@phosphor-icons/react";
import { type Workspace } from "@/data/model";
import {
	AssetHero,
	AssetSection,
	BreakdownPie,
	BreakdownTree,
	expenseRows,
	incomeRows,
	MealPanel,
	TrendPanel
} from "@/features/insights/FinancialPanels";
import { PaymentReminders } from "@/features/insights/PaymentReminders";
import { AddButton, Button, PageHead, PanelTitle } from "@/ui/components";
import { inRange, PeriodPicker, usePeriod } from "@/ui/Period";

export default function Overview({
	data,
	add,
	hermes
}: {
	data: Workspace;
	add: () => void;
	hermes: () => void;
}) {
	const { period } = usePeriod();
	const rows = data.transactions.filter(row => inRange(row.date, period));
	const expense = expenseRows(rows);
	const income = incomeRows(rows);
	const keys = [
		{
			key: "todo",
			label: "待處理",
			count: rows.filter(row => row.status === "pending" && (row.review === "advance" || row.deferred)).length
		},
		{
			key: "audit",
			label: "待審核",
			count: rows.filter(
				row => row.status === "pending" && row.review !== "meal" && row.review !== "advance" && !row.deferred
			).length
		},
		{ key: "done", label: "已處理", count: rows.filter(row => row.status === "done" && row.review).length },
		{
			key: "missing",
			label: "缺少餐次",
			count: rows.filter(row => row.status === "pending" && row.review === "meal").length
		},
		{ key: "waiting", label: "等待入帳", count: rows.filter(row => row.status === "waiting").length }
	];
	return (
		<>
			<PageHead title="財務總覽">
				<PeriodPicker />
				<Button onClick={hermes}>Hermes 暫存</Button>
				<AddButton onClick={add} label="新增記錄" />
			</PageHead>
			<div className="overview-hero-grid">
				<AssetHero data={data} compact />
				<TrendPanel key={period.start + period.end} data={data} rows={rows} period={period} />
			</div>
			<section className="panel queue-overview">
				<PanelTitle
					actions={
						<a className="text-link" href="#/review">
							開啟待核對 <ArrowRightIcon size={16} />
						</a>
					}
				>
					需要處理
				</PanelTitle>
				<div className="queue-cards">
					{keys.map(item => (
						<a href={`#/review?view=${item.key}`} key={item.key}>
							<span>{item.label}</span>
							<strong>{item.count}</strong>
							<span>{item.key === "missing" ? "餐" : "筆"}</span>
						</a>
					))}
				</div>
			</section>
			<PaymentReminders data={data} />
			<div className="overview-pair">
				<BreakdownTree title="花費與商家" data={data} rows={expense} />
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
