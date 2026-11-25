import { BarChart, LineChart, PieChart, TreemapChart, type TreemapSeriesOption, type BarSeriesOption, type LineSeriesOption, type PieSeriesOption } from "echarts/charts";
import { DataZoomComponent, GridComponent, TooltipComponent, type DataZoomComponentOption, type GridComponentOption, type TooltipComponentOption } from "echarts/components";
import { type ComposeOption, type EChartsType, init, use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";

use([BarChart, LineChart, PieChart, TreemapChart, DataZoomComponent, GridComponent, TooltipComponent, CanvasRenderer]);
export type ChartOption = ComposeOption<BarSeriesOption | LineSeriesOption | PieSeriesOption | TreemapSeriesOption | DataZoomComponentOption | GridComponentOption | TooltipComponentOption>;
export const plotColors = ["#3e6f7c", "#82945f", "#a67e62", "#ba8e52", "#957788", "#6d8c9d", "#889d91", "#b75b45", "#65808b"];
export const axis = {
	axisLine: { show: false },
	axisTick: { show: false },
	axisLabel: { color: "#526375", fontSize: 12, margin: 12 },
	splitLine: { lineStyle: { color: "#dde5e5", type: "dashed" } }
} as const;
export const tooltip = {
	backgroundColor: "#ffffff",
	borderColor: "#c6d3d7",
	textStyle: { color: "#1f2933" },
	confine: true
} as const;
export const plotGrid = { top: 24, left: 60, right: 20, bottom: 32 };

export default function Chart({
	option,
	label,
	className = "",
	onSelect
}: {
	option: ChartOption;
	label: string;
	className?: string;
	onSelect?: (name: string, dataIndex: number, path?: { name: string }[]) => void;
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
	useEffect(() => {
		const instance = chart.current;
		if (!instance || !onSelect) return;
		const select = (event: { name: string; dataIndex: number; treePathInfo?: { name: string }[] }) => onSelect(event.name, event.dataIndex, event.treePathInfo);
		instance.on("click", select);
		return () => {
			instance.off("click", select);
		};
	}, [onSelect]);
	return <div className={`chart ${className}`} ref={element} role="img" aria-label={label} />;
}
