import { mealSlots } from "@em-money/core/meals";
import { money, transactionCurrency, shortDate, type Transaction, type Workspace } from "@em-money/core/model";

const dayStart = 4 * 60;
const dayLength = 24 * 60;
const ticks = [6, 9, 12, 15, 18, 21, 24];

const minutesOf = (time?: string) => {
	const match = time?.match(/^([01]\d|2[0-3]):([0-5]\d)/);
	if (!match) return undefined;
	const minutes = Number(match[1]) * 60 + Number(match[2]);
	return minutes < dayStart ? minutes + dayLength : minutes;
};
const position = (minutes: number) => `${((minutes - dayStart) / dayLength) * 100}%`;

/**
 * The day's food spending on a 04:00–04:00 axis with the meal each purchase was given, so a reviewer can see why
 * a purchase is lunch or dinner and spot a missing or doubled meal.
 */
export default function DayMealTimeline({ data, row }: { data: Workspace; row: Transaction }) {
	const rows = data.transactions
		.filter(item => item.date === row.date && item.category === "餐飲" && item.kind !== "income" && !item.skip && !item.cancelled && item.status !== "waiting" && item.review !== "meal")
		.toSorted((a, b) => (minutesOf(a.time) ?? 9999) - (minutesOf(b.time) ?? 9999));
	const timed = rows.filter(item => minutesOf(item.time) !== undefined);
	return (
		<section className="day-meals field-wide" aria-label={`${shortDate(row.date)} 當天的餐食`}>
			<div className="day-meals-head">
				<strong>{shortDate(row.date)} 當天餐食</strong>
				<span className="muted">依當天順序判斷；手動指定的餐次會固定，其他依它重新排列</span>
			</div>
			<ul className="day-meals-slots">
				{mealSlots.map(slot => {
					const meals = rows.filter(item => item.meal === slot);
					return (
						<li key={slot} className={meals.length ? "day-meals-slot-filled" : undefined}>
							<span>{slot}</span>
							<strong>{meals.length ? meals.map(item => item.time ?? "時間不明").join("、") : "—"}</strong>
						</li>
					);
				})}
			</ul>
			<div className="day-meals-track" aria-hidden="true">
				{ticks.map(hour => (
					<span key={hour} className="day-meals-tick" style={{ left: position(hour * 60) }}>
						{String(hour % 24).padStart(2, "0")}
					</span>
				))}
				{timed.map(item => (
					<span
						key={item.id}
						className={`day-meals-marker${item.id === row.id ? " day-meals-current" : ""}${item.meal === "點心" ? " day-meals-snack" : ""}`}
						style={{ left: position(minutesOf(item.time)!) }}
						title={`${item.time} ${item.name} ${money(item.amount, transactionCurrency(item, data.accounts))} · ${item.meal ?? "未判斷"}`}
					>
						{item.meal ?? "?"}
					</span>
				))}
			</div>
			<ul className="day-meals-list">
				{rows.map(item => (
					<li key={item.id} className={item.id === row.id ? "day-meals-current" : undefined}>
						<span className="day-meals-time">{item.time ?? "時間不明"}</span>
						<span className="day-meals-name">{item.name}</span>
						<span>{money(item.amount, transactionCurrency(item, data.accounts))}</span>
						<span className="day-meals-meal">
							{item.meal ?? "—"}
							<small>{item.meal ? (item.autoSubcategory ? "自動" : "手動") : item.time ? "" : "無法判斷"}</small>
						</span>
					</li>
				))}
			</ul>
		</section>
	);
}
