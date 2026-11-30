import { mealCalendar, mealSlots, type MealDay } from "@em-money/core/meals";
import { money, transactionCurrency, type Transaction, type Workspace } from "@em-money/core/model";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button, PanelTitle } from "@/ui/components";
import { usePeriod } from "@/ui/Period";

const weekdays = ["一", "二", "三", "四", "五", "六", "日"];

const monthEnd = (month: string) => {
	const [year, index] = month.split("-").map(Number);
	return `${month}-${String(new Date(Date.UTC(year, index, 0)).getUTCDate()).padStart(2, "0")}`;
};
const shiftMonth = (month: string, offset: number) => {
	const [year, index] = month.split("-").map(Number);
	const date = new Date(Date.UTC(year, index - 1 + offset, 1));
	return date.toISOString().slice(0, 7);
};
/** Monday-first column of a date (0 = Monday). */
const column = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const describe = (rows: Transaction[], data: Workspace) => rows.map(row => `${row.time ?? "時間不明"} ${row.name} ${money(row.amount, transactionCurrency(row, data.accounts))}`).join("\n");

/**
 * A month of meals, one bar per meal (早餐, 午餐, 晚餐, 宵夜) in each day. A day with no transactions at all is
 * hatched as unrecorded, so a missing meal on a recorded day reads as skipped rather than forgotten.
 */
export default function MealCalendar({ data }: { data: Workspace }) {
	const { today, period } = usePeriod();
	const [month, setMonth] = useState((period.end < today ? period.end : today).slice(0, 7));
	const days = mealCalendar(data, `${month}-01`, monthEnd(month));
	const past = days.filter(day => day.date <= today);
	const recorded = past.filter(day => day.recorded);
	const meals = recorded.reduce((total, day) => total + mealSlots.filter(slot => day.slots[slot].length).length, 0);
	const skipped = new Set(data.transactions.filter(row => row.review === "meal" && row.skip && row.status === "done").map(row => `${row.date}/${row.meal}`));
	const skippedBreakfast = past.filter(day => skipped.has(`${day.date}/早餐`)).length;
	return (
		<section className="panel meal-calendar" aria-label="餐食日曆">
			<PanelTitle
				actions={
					<div className="meal-calendar-nav">
						<Button variant="icon" aria-label="上個月" onClick={() => setMonth(shiftMonth(month, -1))}>
							<CaretLeftIcon size={15} />
						</Button>
						<strong>{`${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月`}</strong>
						<Button variant="icon" aria-label="下個月" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}>
							<CaretRightIcon size={15} />
						</Button>
					</div>
				}
			>
				餐食日曆
			</PanelTitle>
			<dl className="meal-calendar-stats">
				<div>
					<dt>平均每日餐數</dt>
					<dd>{recorded.length ? (meals / recorded.length).toFixed(1) : "—"}</dd>
				</div>
				<div>
					<dt>沒吃早餐</dt>
					<dd>{skippedBreakfast} 天</dd>
				</div>
				<div>
					<dt>未記帳</dt>
					<dd>{past.length - recorded.length} 天</dd>
				</div>
			</dl>
			<div className="meal-calendar-grid" role="grid" aria-label={`${month} 每日餐食`}>
				{weekdays.map(day => (
					<div key={day} className="meal-calendar-weekday" role="columnheader">
						{day}
					</div>
				))}
				{Array.from({ length: column(days[0].date) }, (_, index) => (
					<div key={`blank-${index}`} className="meal-day meal-day-blank" aria-hidden="true" />
				))}
				{days.map(day => (
					<Day key={day.date} data={data} day={day} future={day.date > today} today={day.date === today} />
				))}
			</div>
			<div className="chart-legend meal-calendar-legend">
				<span>
					<i className="meal-bar meal-bar-filled" />
					有記錄的一餐
				</span>
				<span>
					<i className="meal-bar" />
					沒有記錄
				</span>
				<span>
					<i className="meal-snack" />
					點心
				</span>
				<span>
					<i className="meal-day-swatch" />
					當天沒有任何交易
				</span>
			</div>
		</section>
	);
}

function Day({ data, day, future, today }: { data: Workspace; day: MealDay; future: boolean; today: boolean }) {
	const unrecorded = !future && !day.recorded;
	const skipped = new Set(data.transactions.filter(row => row.date === day.date && row.review === "meal" && row.skip && row.status === "done").map(row => row.meal));
	const label = `${Number(day.date.slice(5, 7))} 月 ${Number(day.date.slice(8))} 日`;
	return (
		<div
			role="gridcell"
			className={`meal-day${unrecorded ? " meal-day-unrecorded" : ""}${future ? " meal-day-future" : ""}${today ? " meal-day-today" : ""}`}
			aria-label={`${label}${unrecorded ? "，沒有任何交易" : ""}`}
		>
			<a className="meal-day-date" href={`#/ledger?date=${day.date}`} aria-label={`${label}的交易`}>
				{Number(day.date.slice(8))}
			</a>
			{!future && (
				<>
					{mealSlots.map(slot => {
						const rows = day.slots[slot];
						return (
							<span
								key={slot}
								className={`meal-bar${rows.length ? " meal-bar-filled" : ""}`}
								title={rows.length ? `${slot}\n${describe(rows, data)}` : `${slot}：${skipped.has(slot) ? "未用餐" : "沒有記錄"}`}
							>
								<span className="meal-bar-label">
									{slot.slice(0, 1)}
									{skipped.has(slot) ? " ×" : ""}
								</span>
							</span>
						);
					})}
					<span className="meal-day-extra">
						{day.slots.點心.map(row => (
							<i key={row.id} className="meal-snack" title={`點心\n${describe([row], data)}`} />
						))}
						{day.unplaced.length > 0 && (
							<span className="meal-unplaced" title={`時間不明，無法判斷餐次\n${describe(day.unplaced, data)}`}>
								?{day.unplaced.length}
							</span>
						)}
					</span>
				</>
			)}
		</div>
	);
}
