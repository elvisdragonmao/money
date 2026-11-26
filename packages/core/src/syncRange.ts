import { z } from "zod";

export const syncRangeSchema = z
	.discriminatedUnion("mode", [
		z.object({ mode: z.literal("all") }),
		z.object({ mode: z.literal("week") }),
		z.object({ mode: z.literal("month") }),
		z.object({ mode: z.literal("custom"), start: z.iso.date(), end: z.iso.date() })
	])
	.refine(
		range => {
			try {
				cathayQueryRanges(range);
				return true;
			} catch {
				return false;
			}
		},
		{ message: "請選擇 2019/01/01 至今天的有效日期範圍" }
	);
export type SyncRange = z.infer<typeof syncRangeSchema>;

export function cathayQueryRanges(selection: SyncRange, now = new Date()) {
	const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
	const end = selection.mode === "custom" ? selection.end : today;
	let start = selection.mode === "all" ? "2019-01-01" : selection.mode === "custom" ? selection.start : today.slice(0, 8) + "01";
	if (selection.mode === "week") {
		const date = new Date(today + "T00:00:00Z");
		date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
		start = date.toISOString().slice(0, 10);
	}
	if (start > end || end > today || start < "2019-01-01") throw new Error("請選擇 2019/01/01 至今天的有效日期範圍");
	const ranges: { start: string; end: string }[] = [];
	while (start <= end) {
		const stop = [start.slice(0, 4) + "-12-31", end].sort()[0];
		ranges.push({ start, end: stop });
		start = String(Number(start.slice(0, 4)) + 1) + "-01-01";
	}
	return ranges;
}
