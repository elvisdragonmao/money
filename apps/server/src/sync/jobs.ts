import type { SyncRange } from "@em-money/core/syncRange";
import type { SyncChallenge, SyncJob, SyncStep, SyncStepReporter, SyncTrace } from "@em-money/core/syncJob";
import type { BankId } from "../sources/registry.ts";
import type { BankCredentials } from "../storage/vault.ts";

export type VerificationPrompt = { kind: "oauth"; url: string; completion: Promise<string | undefined> } | { kind: "sms"; expiresInMs?: number } | { kind: "app" | "email" | "email_code" | "passkey" | "totp" } | { kind: "image"; image: Buffer };
export type Verification = {
	signal: AbortSignal;
	credentials?: () => BankCredentials | undefined;
	saveCredentials?: (credentials: BankCredentials) => void;
	oauthRedirectUrl?: string;
	step?: SyncStepReporter;
	ask: (prompt: VerificationPrompt) => Promise<string | undefined>;
};
type Pending = {
	view: SyncChallenge;
	image?: Buffer;
	finish: (code?: string) => void;
};
export type SyncScope = { source?: BankId; sources?: BankId[]; authorize?: boolean; range?: SyncRange };
type JobResult = { result: string; count: number; detail?: string; runId?: string };
type TraceUpdate = (bank: BankId, event: SyncTrace[number]) => void;
const waitingSteps: Record<VerificationPrompt["kind"], SyncStep> = {
	oauth: "oauth_waiting",
	totp: "totp_waiting",
	sms: "sms_waiting",
	image: "image_waiting",
	app: "app_waiting",
	email: "email_waiting",
	email_code: "email_code_waiting",
	passkey: "passkey_waiting"
};
const lifetime = { oauth: 600000, totp: 90000, sms: 120_000, image: 90_000, app: 120_000, email: 300_000, email_code: 180_000, passkey: 300_000 };

export function createSyncJobs(run: (owner: string, scope: SyncScope, verification: (bank: BankId, step: SyncStepReporter) => Verification, update: TraceUpdate) => Promise<JobResult | undefined>) {
	type Job = {
		owner: string;
		scope: SyncScope;
		id: string;
		status: "running" | "done" | "failed";
		result?: JobResult;
		controller: AbortController;
		pending: Map<string, Pending>;
		trace: Map<BankId, SyncTrace>;
		completion?: Promise<void>;
	};
	let current: Job | undefined;
	function view(job: Job): SyncJob {
		const base = { id: job.id, trace: [...job.trace].map(([source, events]) => ({ source, events })) };
		if (job.status === "running") return { ...base, status: "running", challenges: [...job.pending.values()].map(item => item.view) };
		if (job.result) return { ...base, status: "done", ...job.result };
		return { ...base, status: "failed" };
	}
	function start(owner: string, scope: SyncScope) {
		if (current?.status === "running")
			return current.owner === owner &&
				current.scope.source === scope.source &&
				JSON.stringify(current.scope.sources) === JSON.stringify(scope.sources) &&
				!!current.scope.authorize === !!scope.authorize &&
				JSON.stringify(current.scope.range) === JSON.stringify(scope.range)
				? view(current)
				: undefined;
		const job: Job = { owner, scope, id: crypto.randomUUID(), status: "running", controller: new AbortController(), pending: new Map(), trace: new Map() };
		current = job;
		const { signal } = job.controller;
		function update(bank: BankId, event: SyncTrace[number]) {
			const events = job.trace.get(bank);
			if (events) events.push(event);
			else job.trace.set(bank, [event]);
		}
		const verification = (bank: BankId, step: SyncStepReporter): Verification => ({
			signal,
			step,
			ask: prompt => {
				if (signal.aborted) {
					if (prompt.kind === "image") prompt.image.fill(0);
					return Promise.resolve(undefined);
				}
				step(waitingSteps[prompt.kind]);
				return new Promise(resolve => {
					const id = crypto.randomUUID();
					const ttl = prompt.kind === "sms" && prompt.expiresInMs !== undefined ? Math.min(300_000, Math.max(1000, prompt.expiresInMs)) : lifetime[prompt.kind];
					const finish = (code?: string, reason: SyncStep = code ? "answer_received" : "answer_skipped") => {
						if (!job.pending.delete(id)) return;
						if (prompt.kind === "image") prompt.image.fill(0);
						clearTimeout(timer);
						signal.removeEventListener("abort", cancel);
						step(reason);
						resolve(code);
					};
					const cancel = () => finish(undefined, "answer_cancelled");
					const timer = setTimeout(() => finish(undefined, "answer_timeout"), ttl);
					job.pending.set(id, {
						view: { id, source: bank, kind: prompt.kind, expiresAt: Date.now() + ttl, ...(prompt.kind === "oauth" ? { authorizationUrl: prompt.url } : {}) },
						image: prompt.kind === "image" ? prompt.image : undefined,
						finish
					});
					signal.addEventListener("abort", cancel, { once: true });
					if (prompt.kind === "oauth") void prompt.completion.then(code => finish(code), () => finish());
				});
			}
		});
		job.completion = run(owner, scope, verification, update)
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
			if (item.view.kind === "oauth" && code !== undefined) return "invalid";
			if (
				code !== undefined &&
				!(item.view.kind === "app" || item.view.kind === "email" || item.view.kind === "passkey"
					? code === "approved"
					: (item.view.kind === "email_code" || item.view.kind === "totp")
						? /^\d{6}$/.test(code)
						: item.view.kind === "sms"
							? /^\d{4,10}$/.test(code)
							: /^[a-z\d]{2,16}$/i.test(code))
			)
				return "invalid";
			item.finish(code);
			return "ok";
		},
		running: () => current?.status === "running",
		cancel(owner: string) {
			if (current?.owner === owner && current.status === "running") current.controller.abort();
		},
		async close() {
			current?.controller.abort();
			await current?.completion;
		}
	};
}

export type SyncJobs = ReturnType<typeof createSyncJobs>;
