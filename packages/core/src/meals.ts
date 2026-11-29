import { meals, type Transaction, type Workspace } from "./model.ts";

/**
 * Meal slots for 餐飲 spending, inferred from the order of a day's meals rather than fixed clock ranges:
 * a first meal at 11:00 and a second at 16:00 are lunch and dinner, and breakfast was skipped.
 */

export const mealSlots = ["早餐", "午餐", "晚餐", "宵夜"] as const;
export type MealSlot = (typeof mealSlots)[number];
type Meal = (typeof meals)[number];

/** When each slot can plausibly happen, in minutes after midnight (宵夜 also covers 00:00–04:00 of the next day). */
const windows: Record<MealSlot, [number, number]> = {
	早餐: [4 * 60, 11 * 60],
	午餐: [10 * 60, 16 * 60],
	晚餐: [15 * 60, 22 * 60],
	宵夜: [21 * 60, 28 * 60]
};
/** Purchases this close together are one meal (a lunch and its drink). */
const sameMealMinutes = 60;
/** Purchases before this time belong to the previous night. */
const dayStartMinutes = 4 * 60;

const minutesOf = (time: string | undefined) => {
	const match = time?.match(/^([01]\d|2[0-3]):([0-5]\d)/);
	return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
};
const inWindow = (slot: MealSlot, minutes: number) => {
	const [start, end] = windows[slot];
	const value = minutes < dayStartMinutes ? minutes + 24 * 60 : minutes;
	return value >= start && value < end;
};

/** Real 餐飲 purchases: not refunds, placeholders, skipped rows or rows still waiting for the bank. */
const foodSpending = (row: Transaction) => row.category === "餐飲" && row.kind !== "income" && row.status !== "waiting" && !row.skip && !row.cancelled && row.review !== "meal";
/** 餐飲 spending that can be placed by its time. */
export function mealCandidate(row: Transaction) {
	return foodSpending(row) && minutesOf(row.time) !== undefined;
}
/** 餐飲 spending the bank gave no time for (CTBC reports dates only). */
const untimed = (row: Transaction) => foodSpending(row) && minutesOf(row.time) === undefined;
/** A candidate whose meal the app decides: chosen as 自動判斷, or not given any subcategory yet. */
const automatic = (row: Transaction) => row.autoSubcategory === true || (!row.subcategory && !row.meal);
/** A meal the user (or a rule) fixed, which the inference keeps and plans around. */
const anchor = (row: Transaction): Meal | undefined => (!automatic(row) && row.meal ? row.meal : undefined);
const counted = (row: Transaction) => automatic(row) || !!anchor(row);

/**
 * The meal for each automatic row of one day, keyed by transaction id. A purchase without a time is placed only when
 * nothing else fits: it is the day's one automatic untimed purchase and the timed meals leave exactly one main meal
 * empty between two eaten ones (breakfast and dinner with a bank purchase in between make it lunch).
 */
export function inferDayMeals(rows: Transaction[]) {
	const result = new Map<string, Meal>();
	const ordered = rows.filter(row => mealCandidate(row) && counted(row)).toSorted((a, b) => minutesOf(a.time)! - minutesOf(b.time)!);
	const clusters: Transaction[][] = [];
	for (const row of ordered) {
		const last = clusters.at(-1);
		if (last && minutesOf(row.time)! - minutesOf(last.at(-1)!.time)! <= sameMealMinutes) last.push(row);
		else clusters.push([row]);
	}
	let previous = -1;
	const eaten = new Set<number>();
	for (const cluster of clusters) {
		const start = minutesOf(cluster[0].time)!;
		const fixed = cluster.map(anchor).find(Boolean);
		let meal: Meal;
		if (fixed) meal = fixed;
		else if (start < dayStartMinutes) meal = "宵夜";
		else {
			const index = mealSlots.findIndex((slot, position) => position > previous && inWindow(slot, start));
			meal = index < 0 ? "點心" : mealSlots[index];
		}
		const index = mealSlots.indexOf(meal as MealSlot);
		// Late-night snacks after midnight and 點心 do not move the day's sequence forward.
		if (index >= 0 && start >= dayStartMinutes) {
			previous = Math.max(previous, index);
			eaten.add(index);
		}
		for (const row of cluster) if (automatic(row)) result.set(row.id, meal);
	}
	const withoutTime = rows.filter(untimed);
	for (const row of withoutTime) {
		const fixed = anchor(row);
		if (fixed && mealSlots.includes(fixed as MealSlot)) eaten.add(mealSlots.indexOf(fixed as MealSlot));
	}
	const open = withoutTime.filter(automatic);
	if (open.length === 1) {
		const gaps = [0, 1, 2].filter(slot => !eaten.has(slot) && [...eaten].some(other => other < slot) && [...eaten].some(other => other > slot));
		if (gaps.length === 1) result.set(open[0].id, mealSlots[gaps[0]]);
	}
	return result;
}

/**
 * Applies inferred meals to every automatic 餐飲 row. An untimed row's automatic meal is withdrawn once the day no
 * longer determines it. Rows that already match are returned unchanged.
 */
export function withInferredMeals<T extends Workspace>(data: T): T {
	const days = new Map<string, Transaction[]>();
	for (const row of data.transactions) if (foodSpending(row)) days.set(row.date, [...(days.get(row.date) ?? []), row]);
	const inferred = new Map<string, Meal>();
	for (const rows of days.values()) for (const [id, meal] of inferDayMeals(rows)) inferred.set(id, meal);
	let changed = false;
	const transactions = data.transactions.map(row => {
		const meal = inferred.get(row.id);
		if (!meal && untimed(row) && row.autoSubcategory && row.meal) {
			changed = true;
			return { ...row, meal: undefined, subcategory: undefined, autoSubcategory: undefined };
		}
		if (!meal || (row.meal === meal && row.subcategory === meal && row.autoSubcategory)) return row;
		changed = true;
		return { ...row, meal, subcategory: meal, autoSubcategory: true };
	});
	return changed ? { ...data, transactions } : data;
}

export type MealDay = {
	date: string;
	/** Any transaction recorded on this date, meal or not. A day with none is likely unrecorded rather than skipped. */
	recorded: boolean;
	slots: Record<MealSlot | "點心", Transaction[]>;
	/** 餐飲 spending without a meal, usually because the bank gave no time. */
	unplaced: Transaction[];
};

/** One entry per date in [start, end] with that day's meals by slot, for the meal calendar. */
export function mealCalendar(data: Workspace, start: string, end: string): MealDay[] {
	const byDate = new Map<string, Transaction[]>();
	for (const row of data.transactions) if (row.date >= start && row.date <= end && !row.skip && !row.cancelled && row.review !== "meal") byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
	const days: MealDay[] = [];
	for (let date = start; date <= end; date = nextDate(date)) {
		const rows = byDate.get(date) ?? [];
		const slots: MealDay["slots"] = { 早餐: [], 午餐: [], 晚餐: [], 宵夜: [], 點心: [] };
		const unplaced: Transaction[] = [];
		for (const row of rows) {
			if (row.category !== "餐飲" || row.kind === "income") continue;
			if (row.meal) slots[row.meal].push(row);
			else unplaced.push(row);
		}
		days.push({ date, recorded: rows.length > 0, slots, unplaced });
	}
	return days;
}

function nextDate(date: string) {
	const next = new Date(`${date}T00:00:00Z`);
	next.setUTCDate(next.getUTCDate() + 1);
	return next.toISOString().slice(0, 10);
}
