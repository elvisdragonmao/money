import {
	BarChart,
	LineChart,
	PieChart,
	type BarSeriesOption,
	type LineSeriesOption,
	type PieSeriesOption
} from "echarts/charts";
import {
	GridComponent,
	TooltipComponent,
	type GridComponentOption,
	type TooltipComponentOption
} from "echarts/components";
import { type ComposeOption, type EChartsType, init, use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";

use([BarChart, LineChart, PieChart, GridComponent, TooltipComponent, CanvasRenderer]);
export type ChartOption = ComposeOption<
	BarSeriesOption | LineSeriesOption | PieSeriesOption | GridComponentOption | TooltipComponentOption
>;
export const plotColors = [
	"#d9f6a7",
	"#8bc6cd",
	"#aaa0ec",
	"#e5ba7d",
	"#d79bb7",
	"#8091b2",
	"#8c9b80",
	"#c4a298",
	"#738a8a"
];
export const axis = {
	axisLine: { show: false },
	axisTick: { show: false },
	axisLabel: { color: "#a09fa7", fontSize: 12, margin: 12 },
	splitLine: { lineStyle: { color: "#2e2e36", type: "dashed" } }
} as const;
export const tooltip = {
	backgroundColor: "#23232a",
	borderColor: "#42424c",
	textStyle: { color: "#f1f1f4" },
	confine: true
} as const;
export const plotGrid = { top: 24, left: 60, right: 20, bottom: 32 };

export default function Chart({
	option,
	label,
	className = ""
}: {
	option: ChartOption;
	label: string;
	className?: string;
}) {
	const element = useRef<HTMLDivElement>(null);
	const chart = useRef<EChartsType>(null);
	useEffect(() => {
		const node = element.current!;
		const instance = init(node);
		chart.current = instance;
		const observer = new ResizeObserver(() => {
			if (node.clientWidth && node.clientHeight) instance.resize();
		});
		observer.observe(node);
		return () => {
			observer.disconnect();
			instance.dispose();
			chart.current = null;
		};
	}, []);
	useEffect(() => {
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		chart.current?.setOption(
			{
				textStyle: { fontFamily: '"Geist Variable", "PingFang TC", sans-serif' },
				animationDuration: reduced ? 0 : 350,
				animationDurationUpdate: reduced ? 0 : 240,
				...option
			},
			{ notMerge: true }
		);
	}, [option]);
	return <div className={`chart ${className}`} ref={element} role="img" aria-label={label} />;
}
