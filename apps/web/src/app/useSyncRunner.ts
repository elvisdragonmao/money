import type { Workspace } from "@em-money/core/model";
import type { SyncJob, SyncMethods } from "@em-money/core/syncJob";
import type { SyncRange } from "@em-money/core/syncRange";
import { useRef, useState } from "react";
import type { useWorkspace } from "@/api/useWorkspace";
import { simulateSync } from "@/demo/seed";

type Options = {
	data?: Workspace;
	live: boolean;
	syncMethods: SyncMethods;
	workspace: ReturnType<typeof useWorkspace>;
	notify: (message: string) => void;
	reducedMotion: boolean;
};

/** Starts syncs (server jobs when live, simulated imports in the demo) and tracks the running job for the verification dialog. */
export function useSyncRunner({ data, live, syncMethods, workspace, notify, reducedMotion }: Options) {
	const [syncing, setSyncing] = useState(false);
	const [job, setJob] = useState<SyncJob>();
	const request = useRef<AbortController>(undefined);
	const lock = useRef(false);

	async function sync(id?: string | string[], authorize = false, range?: SyncRange) {
		if (lock.current || !data) return;
		if (!data.sources.some(source => syncMethods[source.id] && (authorize || source.status === "ready") && (!id || (Array.isArray(id) ? id.includes(source.id) : source.id === id)))) {
			notify(id ? "請先完成此來源的授權" : "目前沒有已授權的同步來源");
			return;
		}
		lock.current = true;
		setSyncing(true);
		setJob(undefined);
		try {
			if (live) {
				const controller = new AbortController();
				request.current = controller;
				const run = await workspace.sync(id, authorize, setJob, controller.signal, range);
				notify(run.detail ?? `${authorize && run.result === "完成" ? "連線完成" : run.result} · 新增 ${run.count} 筆待核對記錄`);
				return;
			}
			await new Promise(resolve => setTimeout(resolve, reducedMotion ? 0 : 420));
			let imported = 0;
			let partial = false;
			const saved = workspace.save(current => {
				const result = Array.isArray(id)
					? id.reduce(
							(state, source) => {
								const next = simulateSync(state.data, source);
								return { data: next.data, imported: state.imported + next.imported };
							},
							{ data: current, imported: 0 }
						)
					: simulateSync(current, id);
				imported = result.imported;
				partial = result.data.runs[0]?.result === "部分完成";
				return result.data;
			});
			const detail = imported ? `新增 ${imported} 筆待核對記錄` : "沒有新記錄";
			notify(`同步${partial ? "部分完成" : "完成"}，${detail}${saved ? "" : "（僅保留在本次頁面）"}`);
		} catch (error) {
			if (!request.current?.signal.aborted) notify(error instanceof Error ? error.message : "無法完成同步");
		} finally {
			lock.current = false;
			request.current = undefined;
			setSyncing(false);
		}
	}

	return {
		sync,
		syncing,
		job,
		/** Stops following the running job (on login/logout). The server cancels the job itself when the session ends. */
		reset() {
			request.current?.abort();
			setJob(undefined);
		}
	};
}
