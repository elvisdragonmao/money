import { refreshExchangeMatches } from "./exchangeRates.ts";
import { localTimestamp } from "@em-money/core/model";
import { syncEvidenceSchema, type SyncMethods, type SyncStepReporter, type SyncTrace } from "@em-money/core/syncJob";
import { walletSourceSchema } from "@em-money/core/walletImports";
import type { Sessions } from "../auth/sessions.ts";
import { bankIds, bankSyncMethod, type BankId } from "../sources/registry.ts";
import type { WorkspaceStore } from "../storage/database.ts";
import type { Vault } from "../storage/vault.ts";
import { applySync } from "./importStatement.ts";
import { createSyncJobs, type SyncScope, type Verification } from "./jobs.ts";
import type { BankReader } from "./statement.ts";

/** Sources that store refreshed credentials (OAuth tokens, report logins) and therefore need the vault key during a sync. */
const credentialSources: readonly BankId[] = ["etherfi", "paypal", "wise"];

type Tracking = {
	verify: (bank: BankId, step: SyncStepReporter) => Verification;
	update: (bank: BankId, event: SyncTrace[number]) => void;
};

export type SyncServiceConfig = {
	origin: string;
	password: () => string | undefined;
	readBank: BankReader;
	configuredBanks: ReadonlySet<string>;
	syncMethods?: SyncMethods;
};

/** Runs syncs: picks eligible sources, reads them in parallel, and commits all results in one workspace change. */
export function createSyncService(config: SyncServiceConfig, database: WorkspaceStore, vault: Vault, sessions: Sessions) {
	let syncing = false;
	let running: Promise<unknown> | undefined;
	const shutdown = new AbortController();
	const oauthRedirectUrl = `${config.origin}/api/oauth/etherfi/callback`;
	const available = (id: string) => !walletSourceSchema.safeParse(id).success && config.configuredBanks.has(id);
	const syncMethods = config.syncMethods ?? Object.fromEntries(bankIds.filter(available).map(id => [id, bankSyncMethod(id)]));
	const revoked = (bank: BankId) => database.sources().some(source => source.id === bank && source.status === "off");

	function storeCredentials(key: Buffer, bank: BankId, credentials: NonNullable<ReturnType<Vault["credentials"]>[BankId]>) {
		if (revoked(bank)) throw new Error("來源已撤銷連線");
		const current = vault.credentials(key);
		vault.store(key, { ...current, [bank]: { ...current[bank], ...credentials } });
	}

	function eligibleSources({ source, sources, authorize }: SyncScope) {
		const stored = database.sources();
		return (source ? [source] : (sources ?? bankIds)).filter(bank => available(bank) && (authorize || stored.some(item => item.id === bank && item.status === "ready")));
	}
	function unavailable(scope: SyncScope) {
		if (!scope.source) return "目前沒有已授權的同步來源";
		return available(scope.source) ? "請先完成此來源的授權" : "此來源尚未接入";
	}

	function sync(trigger: "manual" | "scheduled", scope: SyncScope = {}, tracking?: Tracking) {
		if (syncing || shutdown.signal.aborted) return Promise.resolve(undefined);
		const selected = eligibleSources(scope);
		if (!selected.length) return Promise.resolve(undefined);
		syncing = true;
		const result = runSync(trigger, scope, selected, tracking);
		running = result.catch(() => {});
		return result;
	}

	async function runSync(trigger: "manual" | "scheduled", scope: SyncScope, selected: BankId[], tracking?: Tracking) {
		let unattendedKey: Buffer | undefined;
		const unattendedController = new AbortController();
		const stop = () => unattendedController.abort();
		shutdown.signal.addEventListener("abort", stop);
		try {
			if (!tracking && selected.some(bank => credentialSources.includes(bank))) {
				const password = config.password();
				unattendedKey = sessions.copyAnyKey() ?? (password ? await vault.unlock(password) : undefined);
			}
			if (scope.authorize) database.change(data => ({ ...data, sources: data.sources.map(item => (selected.includes(item.id as BankId) ? { ...item, status: "auth" } : item)) }));
			const outcomes = await Promise.all(
				selected.map(async bank => {
					const trace: SyncTrace = [];
					const step: SyncStepReporter = (step, evidence) => {
						if (trace.length >= 255) return;
						const event = { at: Date.now(), step, evidence: syncEvidenceSchema.safeParse(evidence).data };
						trace.push(event);
						tracking?.update(bank, event);
					};
					step("start");
					const requested = scope.range?.mode === "custom" ? `${scope.range.start} ～ ${scope.range.end}` : { all: "全部可查紀錄", week: "本週", month: "本月" }[scope.range?.mode ?? "all"];
					step("range_requested", { expected: "本次要求的匯入範圍", observed: requested + "（臺北時間）" });
					const verification =
						tracking?.verify(bank, step) ??
						(credentialSources.includes(bank) && unattendedKey
							? {
									signal: unattendedController.signal,
									step,
									oauthRedirectUrl,
									credentials: () => vault.credentials(unattendedKey!)[bank],
									saveCredentials: credentials => storeCredentials(unattendedKey!, bank, credentials),
									ask: async () => undefined
								}
							: undefined);
					const read = await config.readBank(bank, verification, step, scope.range).catch(() => ({ status: "error" as const, detail: "未能讀取此來源" }));
					const outcome =
						"statement" in read
							? read
							: trace.some(event => event.step === "answer_timeout")
								? { status: "error" as const, detail: "等待驗證逾時", requiresAuthorization: true }
								: trace.some(event => event.step === "answer_skipped" || event.step === "answer_cancelled")
									? { status: "skipped" as const, detail: "驗證未完成，已略過" }
									: read;
					if ("statement" in outcome) step("statement_ready");
					return { bank, outcome, trace };
				})
			);
			await refreshExchangeMatches(database);
			const current = database.change(data => {
				const results = outcomes.map(item => {
					const outcome = data.sources.some(source => source.id === item.bank && source.status === "off") ? { status: "skipped" as const, detail: "已撤銷連線" } : item.outcome;
					const event = { at: Date.now(), step: "statement" in outcome ? ("commit" as const) : outcome.status === "error" ? ("failed" as const) : ("skipped" as const) };
					return { bank: item.bank, outcome, trace: [...item.trace, event] };
				});
				return applySync(data, results, trigger).data;
			})!;
			await refreshExchangeMatches(database);
			if (tracking)
				for (const [index, check] of (current.data.runs[0]?.checks ?? []).entries()) {
					const last = check.trace?.at(-1);
					if (last) tracking.update(outcomes[index].bank, last);
				}
			return database.read();
		} finally {
			shutdown.signal.removeEventListener("abort", stop);
			unattendedController.abort();
			unattendedKey?.fill(0);
			syncing = false;
		}
	}

	/** Interactive sync jobs: verification prompts are answered from the browser of the session that started the job. */
	const jobs = createSyncJobs(async (owner, scope, verification, update) => {
		const run = (
			await sync("manual", scope, {
				update,
				verify: (bank, step) => ({
					...verification(bank, step),
					oauthRedirectUrl,
					saveCredentials: credentials => {
						const key = sessions.key(owner);
						if (!key) throw new Error("帳本登入已失效");
						storeCredentials(key, bank, credentials);
					},
					credentials: () => {
						const key = sessions.key(owner);
						return key ? vault.credentials(key)[bank] : undefined;
					}
				})
			})
		)?.data.runs[0];
		if (run) return { runId: run.id, result: run.result, count: run.count, detail: scope.source && run.result !== "完成" ? run.checks?.[0]?.detail : undefined };
	});
	sessions.onEnd(owner => jobs.cancel(owner));

	/** Checks every 30 seconds whether the daily scheduled sync (Asia/Taipei time) is due; each date runs at most once. */
	function startScheduler() {
		const timer = setInterval(() => {
			const schedule = database.setting("schedule");
			const sources = database.sources();
			const [date, time] = localTimestamp().split(" ");
			if (syncing || !schedule.enabled || time !== schedule.time || !sources.some(item => item.status === "ready" && available(item.id)) || !database.claimSchedule(date)) return;
			void sync("scheduled").catch(() => {});
		}, 30_000);
		return () => clearInterval(timer);
	}

	return {
		sync,
		jobs,
		available,
		syncMethods,
		eligibleSources,
		unavailable,
		startScheduler,
		isSyncing: () => syncing,
		/** Stops new syncs, aborts running ones and waits for them, so results are committed before the database closes. */
		async close() {
			shutdown.abort();
			await jobs.close();
			await running;
		}
	};
}

export type SyncService = ReturnType<typeof createSyncService>;
