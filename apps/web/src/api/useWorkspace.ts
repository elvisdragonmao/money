import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { z } from "zod";
import { type Workspace, workspaceSchema } from "@em-money/core/model";
import { ApiError, api, fetchWorkspace, stateSchema, type ServerState } from "@/api/client";
import type { SyncRange } from "@em-money/core/syncRange";
import { syncJobSchema, type SyncJob } from "@em-money/core/syncJob";
import type { WalletSource } from "@em-money/core/walletImports";
import { allocateAdvanceExpenses } from "@em-money/core/fundFlows";
import { withInferredMeals } from "@em-money/core/meals";
import { applyWorkspacePatch, diffWorkspace, isEmptyPatch, workspacePatchSchema } from "@em-money/core/workspacePatch";
import { additionalSources, ipassMoneySource } from "@/features/sync/sourceCatalog";
import { seed } from "@/demo/seed";

const storageKey = "em-money-demo/v1";
const demoKey = ["workspace", "demo"] as const;
const liveKey = ["workspace", "server"] as const;
const commitSchema = z.object({ revision: z.number().int().nonnegative(), base: z.number().int().nonnegative(), changes: workspacePatchSchema });
const importResult = stateSchema.extend({ imported: z.number().int().nonnegative(), duplicates: z.number().int().nonnegative(), unreadable: z.number().int().nonnegative() });

function readScreenshot(file: File) {
	return new Promise<{ mime: string; base64: string }>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve({ mime: file.type, base64: String(reader.result).split(",", 2)[1] ?? "" });
		reader.onerror = () => reject(new Error("無法讀取其中一張截圖"));
		reader.readAsDataURL(file);
	});
}

function loadDemo() {
	try {
		const parsed = workspaceSchema.safeParse(JSON.parse(localStorage.getItem(storageKey) ?? "null"));
		if (parsed.success)
			return {
				...parsed.data,
				sources: [
					...parsed.data.sources.map(source => (source.id === ipassMoneySource.id ? ipassMoneySource : source)),
					...additionalSources.filter(source => !parsed.data.sources.some(item => item.id === source.id))
				]
			};
	} catch {
		// Use the preview defaults when browser storage is unavailable.
	}
	return seed();
}

export function useWorkspace(mode: "demo" | "live" | "closed") {
	const queryClient = useQueryClient();
	const [writeError, setWriteError] = useState<Error>();
	const pending = useRef(Promise.resolve());
	const generation = useRef(0);
	/** The last ledger copy known to match the server; patches are built against it. */
	const confirmed = useRef<ServerState>(undefined);
	/** Local edits shown optimistically but not yet committed. */
	const queued = useRef(0);
	/**
	 * Edits made after the session expired (the server restarted, or the login ran out). They stay on screen and
	 * are replayed against the latest ledger once the user signs in again, like edits after a 409.
	 */
	const parked = useRef<((current: Workspace) => Workspace)[]>([]);
	const [parkedCount, setParkedCount] = useState(0);
	const park = (update: (current: Workspace) => Workspace) => {
		parked.current.push(update);
		setParkedCount(parked.current.length);
	};
	const expiredError = (error: unknown) => error instanceof ApiError && error.status === 401;
	const demo = useQuery({ queryKey: demoKey, queryFn: loadDemo, enabled: mode === "demo", staleTime: Infinity });
	const server = useQuery({
		queryKey: liveKey,
		queryFn: async ({ signal }) => (confirmed.current = await fetchWorkspace(signal)),
		enabled: mode === "live",
		staleTime: Infinity,
		retry: false
	});

	function save(update: (current: Workspace) => Workspace) {
		if (mode === "demo") {
			const current = queryClient.getQueryData<Workspace>(demoKey);
			if (!current) return false;
			const data = withInferredMeals(allocateAdvanceExpenses(update(current)));
			queryClient.setQueryData(demoKey, data);
			try {
				localStorage.setItem(storageKey, JSON.stringify(data));
				return true;
			} catch {
				return false;
			}
		}
		if (mode !== "live") return false;
		const view = queryClient.getQueryData<ServerState>(liveKey);
		if (!view || !confirmed.current) return false;
		const data = withInferredMeals(allocateAdvanceExpenses(update(view.data)));
		const changes = diffWorkspace(view.data, data);
		if (isEmptyPatch(changes)) return true;
		queryClient.setQueryData(liveKey, { revision: view.revision, data });
		if (parked.current.length) {
			// Signed out: keep the edit until the user signs in again.
			park(update);
			return true;
		}
		const epoch = generation.current;
		queued.current++;
		setWriteError(undefined);
		pending.current = pending.current.then(async () => {
			if (epoch !== generation.current) {
				queued.current--;
				// Queued behind an edit that found the session expired: keep it with that one.
				if (parked.current.length) park(update);
				return;
			}
			let patch = changes;
			try {
				for (let attempt = 0; ; attempt++) {
					const base = confirmed.current!;
					try {
						const result = commitSchema.parse(await api("/api/workspace", "PUT", { revision: base.revision, changes: patch }));
						// The server's changes turn the ledger at `result.base` into the committed one.
						confirmed.current = result.base === base.revision ? { revision: result.revision, data: applyWorkspacePatch(base.data, result.changes) } : await fetchWorkspace();
						break;
					} catch (error) {
						// Someone else changed the same records (sync, MCP, another tab). Edits are pure functions of the
						// ledger, so re-apply this one to the latest version instead of dropping it.
						if (!(error instanceof ApiError && error.status === 409) || attempt >= 2) throw error;
						confirmed.current = await fetchWorkspace();
						patch = diffWorkspace(confirmed.current.data, withInferredMeals(allocateAdvanceExpenses(update(confirmed.current.data))));
						if (isEmptyPatch(patch)) break;
					}
				}
				queued.current--;
				// Show the server's version once no later local edits are waiting on top of it.
				if (!queued.current && epoch === generation.current) queryClient.setQueryData(liveKey, confirmed.current);
			} catch (error) {
				queued.current--;
				if (epoch !== generation.current) return;
				generation.current++;
				setWriteError(error instanceof Error ? error : new Error("未能儲存修改"));
				if (expiredError(error)) {
					// Nothing reached the server. Keep the edit on screen and send it after the next sign-in.
					park(update);
					return;
				}
				try {
					confirmed.current = await fetchWorkspace();
				} catch {
					// Keep the last confirmed copy, allowing the user to retry.
				}
				if (confirmed.current) queryClient.setQueryData(liveKey, confirmed.current);
			}
		});
		return true;
	}
	async function sync(source: string | string[] | undefined, authorize: boolean, progress: (job: SyncJob) => void, signal: AbortSignal, range?: SyncRange) {
		await pending.current;
		let job = syncJobSchema.parse(await api("/api/sync/jobs", "POST", { ...(Array.isArray(source) ? { sources: source } : { source }), authorize, range }, signal));
		try {
			let failedPolls = 0;
			while (job.status === "running") {
				progress(job);
				await new Promise(resolve => setTimeout(resolve, 750 * (failedPolls + 1)));
				try {
					job = syncJobSchema.parse(await api(`/api/sync/jobs/${job.id}`, "GET", undefined, signal));
					failedPolls = 0;
				} catch (error) {
					// A network blip during a long verification should not stop tracking a job that keeps running on the server.
					const transient = !(error instanceof ApiError) || error.status >= 500;
					if (signal.aborted || !transient || ++failedPolls > 4) throw error;
				}
			}
			progress(job);
			if (job.status === "failed") throw new Error("未能完成同步");
			return job;
		} finally {
			// Even a failed job may have committed source status changes; refresh so the next edit uses the latest revision.
			if (!signal.aborted) {
				const latest = await fetchWorkspace(signal).catch(() => undefined);
				if (latest) reconcile(latest);
			}
		}
	}
	async function setConnection(source: string, status: "off" | "auth") {
		await pending.current;
		const payload = await api(`/api/sources/${encodeURIComponent(source)}`, "POST", { status });
		reconcile(stateSchema.parse(payload));
		return typeof payload.authorizationUrl === "string" ? payload.authorizationUrl : undefined;
	}
	async function uploadWalletScreenshots(source: WalletSource, files: File[]) {
		await pending.current;
		const images = await Promise.all(files.map(readScreenshot));
		const result = importResult.parse(await api(`/api/wallets/${source}/screenshots`, "POST", { images }));
		reconcile(result);
		return { imported: result.imported, duplicates: result.duplicates, unreadable: result.unreadable };
	}
	function reconcile(result: ServerState) {
		if (confirmed.current && confirmed.current.revision > result.revision) return;
		confirmed.current = { revision: result.revision, data: result.data };
		if (!queued.current) queryClient.setQueryData(liveKey, confirmed.current);
	}
	/** Forgets the ledger and any edits waiting for a sign-in (signing out, or signing in afresh). */
	function clear() {
		generation.current++;
		confirmed.current = undefined;
		parked.current = [];
		setParkedCount(0);
		queryClient.removeQueries({ queryKey: liveKey });
		setWriteError(undefined);
	}
	/**
	 * After signing in again: loads the latest ledger without clearing the screen, so open pages and forms stay as
	 * they were, then replays the edits made while signed out. Returns how many were replayed.
	 */
	async function resume() {
		const latest = await fetchWorkspace();
		generation.current++;
		confirmed.current = latest;
		queryClient.setQueryData(liveKey, latest);
		setWriteError(undefined);
		const updates = parked.current;
		parked.current = [];
		setParkedCount(0);
		for (const update of updates) save(update);
		return updates.length;
	}
	const error = mode === "live" ? (writeError ?? server.error) : demo.error;
	return {
		data: mode === "live" ? server.data?.data : demo.data,
		error,
		expired: expiredError(error),
		/** Edits waiting for the user to sign in again. */
		parked: parkedCount,
		save,
		sync,
		uploadWalletScreenshots,
		setConnection,
		clear,
		resume,
		reload: () => void (mode === "live" ? server.refetch() : demo.refetch())
	};
}
