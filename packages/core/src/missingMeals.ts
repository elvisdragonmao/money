import { mealCalendar, withInferredMeals } from "./meals.ts";
import type { Transaction, Workspace } from "./model.ts";

const mainMeals = ["早餐", "午餐", "晚餐"] as const;
// Do not ask the user to explain a meal while there is still time to eat it.
const endsAt = { 早餐: 11, 午餐: 16, 晚餐: 22 };

/** Missing main meals are derived from the calendar; only a saved meal or an explicit skip resolves a slot. */
export function missingMeals(data: Workspace, start: string, end: string, now = new Date()): Transaction[] {
	const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
	const part = (type: Intl.DateTimeFormatPartTypes) => dateParts.find(item => item.type === type)!.value;
	const today = `${part("year")}-${part("month")}-${part("day")}`;
	const hour = Number(part("hour"));
	const first = data.transactions
		.filter(row => row.review !== "meal" && !row.cancelled)
		.map(row => row.date)
		.sort()[0];
	if (!first) return [];
	const from = start > first ? start : first;
	const through = end < today ? end : today;
	if (from > through) return [];
	// Previously saved meal supplements may still carry the old review marker.
	const normalized = withInferredMeals({
		...data,
		transactions: data.transactions.filter(row => row.status !== "waiting").map(row => (row.review === "meal" && row.amount > 0 && !row.skip ? { ...row, review: "category" as const } : row))
	});
	const acknowledgements = new Map(data.transactions.filter(row => row.review === "meal" && row.meal).map(row => [`${row.date}/${row.meal}`, row]));
	const account = data.accounts.find(item => item.type === "現金")?.id ?? "";
	return mealCalendar(normalized, from, through).flatMap(day =>
		mainMeals.flatMap(meal => {
			if (day.slots[meal].length || (day.date === today && hour < endsAt[meal])) return [];
			const prior = acknowledgements.get(`${day.date}/${meal}`);
			if (prior?.skip || prior?.status === "done") return [];
			return [
				{
					...prior,
					id: prior?.id ?? `missing-meal:${day.date}:${meal}`,
					date: day.date,
					name: prior?.name ?? `${meal}（未記錄）`,
					amount: 0,
					account: prior?.account ?? account,
					kind: "expense" as const,
					status: "pending" as const,
					review: "meal" as const,
					category: "餐飲",
					subcategory: "外食",
					meal,
					manual: true
				}
			];
		})
	);
}
