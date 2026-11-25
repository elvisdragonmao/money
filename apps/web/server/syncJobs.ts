import type { SyncChallenge, SyncJob } from "../src/data/syncJob.ts";
import type { BankId } from "./bankSync.ts";
import type { BankCredentials } from "./vault.ts";

export type VerificationPrompt = { kind: "sms" | "app" } | { kind: "image"; image: Buffer };
export type Verification = {
	signal: AbortSignal;
	credentials?: () => BankCredentials | undefined;
	ask: (prompt: VerificationPrompt) => Promise<string | undefined>;
};
type Pending = {
	view: SyncChallenge;
	image?: Buffer;
	finish: (code?: string) => void;
};
export type SyncScope = { source?: BankId; authorize?: boolean };
type JobResult = { result: string; count: number; detail?: string };
const lifetime = { sms: 120_000, image: 90_000, app: 120_000 };

export function createSyncJobs(run: (owner: string, scope: SyncScope, verification: (bank: BankId) => Verification) => Promise<JobResult | undefined>) {
	type Job = {
		owner: string;
		scope: SyncScope;
		id: string;
		status: "running" | "done" | "failed";
		result?: JobResult;
		controller: AbortController;
		pending: Map<string, Pending>;
		completion?: Promise<void>;
	};
	let current: Job | undefined;
	function view(job: Job): SyncJob {
		if (job.status === "running") return { id: job.id, status: "running", challenges: [...job.pending.values()].map(item => item.view) };
		if (job.result) return { id: job.id, status: "done", ...job.result };
		return { id: job.id, status: "failed" };
	}
	function start(owner: string, scope: SyncScope) {
		if (current?.status === "running") return current.owner === owner && current.scope.source === scope.source && !!current.scope.authorize === !!scope.authorize ? view(current) : undefined;
		const job: Job = { owner, scope, id: crypto.randomUUID(), status: "running", controller: new AbortController(), pending: new Map() };
		current = job;
		const { signal } = job.controller;
		const verification = (bank: BankId): Verification => ({
			signal,
			ask: prompt => {
				if (signal.aborted) return Promise.resolve(undefined);
				return new Promise(resolve => {
					const id = crypto.randomUUID();
					const ttl = lifetime[prompt.kind];
					const finish = (code?: string) => {
						if (!job.pending.delete(id)) return;
						clearTimeout(timer);
						signal.removeEventListener("abort", cancel);
						resolve(code);
					};
					const cancel = () => finish();
					const timer = setTimeout(cancel, ttl);
					job.pending.set(id, {
						view: { id, source: bank, kind: prompt.kind, expiresAt: Date.now() + ttl },
						image: prompt.kind === "image" ? prompt.image : undefined,
						finish
					});
					signal.addEventListener("abort", cancel, { once: true });
				});
			}
		});
		job.completion = run(owner, scope, verification)
			.then(
				result => {
					job.result = result;
					job.status = result ? "done" : "failed";
				},
				() => {
					job.status = "failed";
				}
			)
			.finally(() => job.controller.abort());
		return view(job);
	}
	function owned(owner: string, id: string) {
		return current?.owner === owner && current.id === id ? current : undefined;
	}
	return {
		start,
		read(owner: string, id: string) {
			const job = owned(owner, id);
			return job ? view(job) : undefined;
		},
		image(owner: string, id: string, challenge: string) {
			return owned(owner, id)?.pending.get(challenge)?.image;
		},
		answer(owner: string, id: string, challenge: string, code?: string) {
			const item = owned(owner, id)?.pending.get(challenge);
			if (!item) return "missing";
			if (code !== undefined && !(item.view.kind === "app" ? code === "approved" : item.view.kind === "sms" ? /^\d{4,10}$/.test(code) : /^[a-z\d]{2,16}$/i.test(code))) return "invalid";
			item.finish(code);
			return "ok";
		},
		cancel(owner: string) {
			if (current?.owner === owner && current.status === "running") current.controller.abort();
		},
		async close() {
			current?.controller.abort();
			await current?.completion;
		}
	};
}
