import { CheckIcon, ClockIcon, XIcon } from "@phosphor-icons/react";
import { syncSteps, type SyncTrace } from "@/data/syncJob";
import { Badge } from "@/ui/components";

const clock = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

export function SyncTimeline({ events }: { events: SyncTrace }) {
	return (
		<ol className="timeline timeline-vertical timeline-compact timeline-snap-icon sync-timeline" aria-label="同步步驟（台北時間）">
			{events.map(({ at, step }, index) => {
				const [label, tone] = syncSteps[step];
				return (
					<li key={`${step}-${index}`}>
						<div className="timeline-middle">
							<span className="sync-timeline-node" data-tone={tone} aria-hidden="true">
								{tone === "success" ? (
									<CheckIcon size={11} weight="bold" />
								) : tone === "error" ? (
									<XIcon size={11} weight="bold" />
								) : tone === "waiting" ? (
									<ClockIcon size={12} weight="bold" />
								) : (
									<span />
								)}
							</span>
						</div>
						<div className="timeline-end sync-timeline-entry">
							<span>{label}</span>
							<time dateTime={new Date(at).toISOString()}>{clock.format(at)}</time>
						</div>
					</li>
				);
			})}
		</ol>
	);
}

export function SyncSourceLog({ name, events, status, detail, expanded = false }: { name: string; events?: SyncTrace; status?: "done" | "error" | "skipped"; detail?: string; expanded?: boolean }) {
	const waiting = events?.at(-1)?.step.endsWith("_waiting");
	const label = status === "done" ? "完成" : status === "error" ? "失敗" : status === "skipped" ? "略過" : waiting ? "待驗證" : "進行中";
	const tone = status === "done" ? "green" : status === "error" || waiting ? "amber" : "grey";
	const header = (
		<>
			<strong>{name}</strong>
			{detail && <span className="sync-log-detail">{detail}</span>}
			<Badge tone={tone}>{label}</Badge>
		</>
	);
	if (!events?.length) return <div className="sync-log-summary">{header}</div>;
	return (
		<details className="sync-source-log" open={expanded || undefined}>
			<summary className="sync-log-summary">
				<span className="sync-log-caret" aria-hidden="true">
					▸
				</span>
				{header}
			</summary>
			<SyncTimeline events={events} />
		</details>
	);
}

export const formatSyncTime = (at: number) => clock.format(at);
