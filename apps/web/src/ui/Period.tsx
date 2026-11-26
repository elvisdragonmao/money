import { CaretDownIcon, CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { createContext, type FormEvent, type ReactNode, useContext, useRef, useState } from "react";
import { DEMO_DAY, shortDate } from "@em-money/core/model";
import { Button, Field, Select, useDismissDetails } from "@/ui/components";

export type Mode = "day" | "week" | "month" | "custom";
export type Period = { start: string; end: string; mode: Mode };
export function dateOffset(date: string, days: number) {
	const value = new Date(`${date}T00:00:00Z`);
	value.setUTCDate(value.getUTCDate() + days);
	return value.toISOString().slice(0, 10);
}
export function duration({ start, end }: { start: string; end: string }) {
	return (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
}
export function preset(mode: Exclude<Mode, "custom">, anchor = DEMO_DAY): Period {
	if (mode === "day") return { start: anchor, end: anchor, mode };
	if (mode === "week") {
		const weekday = (new Date(`${anchor}T00:00:00Z`).getUTCDay() + 6) % 7;
		return { start: dateOffset(anchor, -weekday), end: dateOffset(anchor, 6 - weekday), mode };
	}
	const [y, m] = anchor.split("-").map(Number);
	return {
		start: `${anchor.slice(0, 7)}-01`,
		end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10),
		mode
	};
}
function shift(period: Period, direction: number): Period {
	if (period.mode === "month") {
		const [year, month] = period.start.split("-").map(Number);
		return preset("month", new Date(Date.UTC(year, month - 1 + direction, 1)).toISOString().slice(0, 10));
	}
	const days = direction * duration(period);
	return { ...period, start: dateOffset(period.start, days), end: dateOffset(period.end, days) };
}
export function recentPeriod(length: "week" | 3 | 6 | 12, today: string): Period {
	if (length === 12) {
		const [year, month, day] = today.split("-").map(Number);
		const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
		return { start: new Date(Date.UTC(year - 1, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10), end: today, mode: "custom" };
	}
	const start =
		length === "week"
			? dateOffset(today, -6)
			: (() => {
					const start = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
					start.setUTCMonth(start.getUTCMonth() - length + 1);
					return start.toISOString().slice(0, 10);
				})();
	return { start, end: today, mode: "custom" };
}
export const inRange = (date: string, period: Period) => date >= period.start && date <= period.end;
export function periodText(period: Period) {
	const [year, month] = period.start.split("-");
	if (period.mode === "month") return `${year} 年 ${Number(month)} 月`;
	if (period.start === period.end) return period.start.replaceAll("-", "/");
	return `${period.start.slice(0, 4) === period.end.slice(0, 4) ? shortDate(period.start) : period.start.replaceAll("-", "/")} – ${shortDate(period.end)}`;
}

const PeriodContext = createContext<{ today: string; period: Period; setPeriod: (period: Period) => void }>({
	today: DEMO_DAY,
	period: preset("month"),
	setPeriod: () => {}
});
export function PeriodProvider({ children, today }: { children: ReactNode; today: string }) {
	const [period, setPeriod] = useState(() => preset("month", today));
	return <PeriodContext.Provider value={{ today, period, setPeriod }}>{children}</PeriodContext.Provider>;
}
export function usePeriod() {
	return useContext(PeriodContext);
}

export function PeriodPicker() {
	const { today, period, setPeriod } = usePeriod();
	const popover = useRef<HTMLDetailsElement>(null);
	useDismissDetails(popover);
	const [editor, setEditor] = useState<"custom" | "month">("custom");
	const [error, setError] = useState("");
	const [prev, next] = {
		day: ["前一天", "後一天"],
		week: ["上一週", "下一週"],
		month: ["上個月", "下個月"],
		custom: ["上一個同長度期間", "下一個同長度期間"]
	}[period.mode];
	function apply(next: Period) {
		setPeriod(next);
		setError("");
		if (popover.current) {
			popover.current.open = false;
			popover.current.querySelector("summary")?.focus();
		}
	}
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		if (editor === "month") {
			apply(preset("month", `${form.get("year")}-${form.get("month")}-01`));
		} else {
			const start = String(form.get("start"));
			const end = String(form.get("end"));
			if (start > end) {
				setError("結束日期不能早於開始日期。");
				return;
			}
			apply({ mode: "custom", start, end });
		}
	}
	return (
		<div className="period-picker" role="group" aria-label="選擇時間範圍">
			<Button variant="icon" title={prev} aria-label={prev} onClick={() => setPeriod(shift(period, -1))}>
				<CaretLeftIcon size={15} weight="bold" />
			</Button>
			<details ref={popover} className="filter-menu period-menu">
				<summary className="btn control">
					{periodText(period)} <CaretDownIcon size={13} />
				</summary>
				<div className="filter-popover period-popover" aria-label="時間範圍">
					<div className="range-presets">
						{(
							[
								["day", "今天"],
								["week", "本週"],
								["month", "本月"]
							] as const
						).map(([mode, label]) => (
							<Button key={mode} onClick={() => apply(preset(mode, today))}>
								{label}
							</Button>
						))}
						<Button onClick={() => apply(recentPeriod("week", today))}>近一週</Button>
						{([3, 6] as const).map(months => (
							<Button key={months} onClick={() => apply(recentPeriod(months, today))}>
								近 {months} 月
							</Button>
						))}
						<Button onClick={() => apply(recentPeriod(12, today))}>近一年</Button>
					</div>
					<div className="segmented">
						<button
							type="button"
							aria-pressed={editor === "custom"}
							onClick={() => {
								setEditor("custom");
								setError("");
							}}
						>
							自訂日期
						</button>
						<button
							type="button"
							aria-pressed={editor === "month"}
							onClick={() => {
								setEditor("month");
								setError("");
							}}
						>
							按月選擇
						</button>
					</div>
					<form key={`${period.start}/${period.end}/${editor}`} className="period-fields" onSubmit={submit}>
						{editor === "month" ? (
							<>
								<Field label="年份">
									<input className="input field-control" type="number" name="year" min="2000" max="2099" required defaultValue={period.start.slice(0, 4)} />
								</Field>
								<Field label="月份">
									<Select name="month" defaultValue={period.start.slice(5, 7)}>
										{Array.from({ length: 12 }, (_, i) => (
											<option value={String(i + 1).padStart(2, "0")} key={i}>
												{i + 1} 月
											</option>
										))}
									</Select>
								</Field>
							</>
						) : (
							<>
								<Field label="開始日期">
									<input className="input field-control" type="date" name="start" defaultValue={period.start} required min="2000-01-01" max="2099-12-31" />
								</Field>
								<Field label="結束日期">
									<input className="input field-control" type="date" name="end" defaultValue={period.end} required min="2000-01-01" max="2099-12-31" />
								</Field>
							</>
						)}
						{error && (
							<p className="form-error field-wide" role="alert">
								{error}
							</p>
						)}
						<Button className="field-wide" variant="primary" type="submit">
							套用
						</Button>
					</form>
				</div>
			</details>
			<Button variant="icon" title={next} aria-label={next} onClick={() => setPeriod(shift(period, 1))}>
				<CaretRightIcon size={15} weight="bold" />
			</Button>
		</div>
	);
}
