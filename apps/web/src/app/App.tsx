import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { lazy, type ReactNode, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { type FundFlow, type Transaction, type Workspace, syncErrorCount, localTimestamp, DEMO_DAY } from "@/data/model";
import { seed, simulateSync } from "@/data/seed";
import { api, getSession, sessionSchema } from "@/data/server";
import type { SyncRange } from "@/data/syncRange";
import type { SyncJob } from "@/data/syncJob";
import { walletAccount, walletSources } from "@/data/walletImports";
import SyncVerification from "@/features/sync/SyncVerification";
import { previewSyncMethods } from "@/features/sync/sourceCatalog";
import { useWorkspace } from "@/data/workspace";
import Review from "@/features/review/Review";
import { Brand, Button, Field } from "@/ui/components";
import { PeriodProvider } from "@/ui/Period";

const SpendingAnalysis = lazy(() => import("@/features/insights/SpendingAnalysis"));
const Overview = lazy(() => import("@/features/insights/Overview"));
const Flows = lazy(() => import("@/features/insights/Flows"));
const Accounts = lazy(() => import("@/features/insights/Assets").then(module => ({ default: module.Accounts })));
const Ledger = lazy(() => import("@/features/ledger/Ledger"));
const TransactionForm = lazy(() => import("@/features/ledger/TransactionForm"));
const Sources = lazy(() => import("@/features/sync/Sources"));
const Settings = lazy(() => import("@/features/sync/Settings"));

const navigation = [
	{ id: "overview", label: "財務總覽" },
	{ id: "review", label: "每日核對" },
	{ id: "ledger", label: "交易明細" },
	{ id: "flows", label: "資金流向" },
	{ id: "accounts", label: "帳戶與資產" },
	{ id: "sync", label: "資料同步" },
	{ id: "settings", label: "設定" }
] as const;
type Route = (typeof navigation)[number]["id"] | "login" | "analysis";
const authKey = "em-money-demo/session";
function loadSession() {
	try {
		return localStorage.getItem(authKey) !== "signed-out";
	} catch {
		return true;
	}
}
function subscribe(listener: () => void) {
	window.addEventListener("hashchange", listener);
	return () => window.removeEventListener("hashchange", listener);
}
const getHash = () => location.hash;
type TransactionEdit = { existing?: Transaction; advance?: Transaction };

export function App() {
	const hash = useSyncExternalStore(subscribe, getHash);
	const requested = hash.slice(2).split("?")[0];
	const redirected = requested === "journal" ? "flows" : requested === "mcp" ? "settings" : requested;
	const route: Route = redirected === "login" || redirected === "analysis" ? redirected : (navigation.find(link => link.id === redirected)?.id ?? "review");
	const [signedIn, setSignedIn] = useState(loadSession);
	const [mobile, setMobile] = useState(false);
	const [editor, setEditor] = useState<TransactionEdit>();
	const [syncing, setSyncing] = useState(false);
	const [syncJob, setSyncJob] = useState<SyncJob>();
	const syncRequest = useRef<AbortController>(undefined);
	const [notice, setNotice] = useState<{ message: string; undo?: () => void; id: number }>();
	const noticeId = useRef(0);
	const syncLock = useRef(false);
	const queryClient = useQueryClient();
	const sessionKey = ["server-session"] as const;
	const auth = useQuery({ queryKey: sessionKey, queryFn: ({ signal }) => getSession(signal), staleTime: Infinity, retry: false });
	const live = auth.data?.backend === true;
	const syncMethods = auth.data?.syncMethods ?? previewSyncMethods;
	const workspace = useWorkspace(live ? (auth.data?.authenticated ? "live" : "closed") : auth.data === null ? "demo" : "closed");
	const { data, save: update } = workspace;
	const reducedMotion = useReducedMotion();
	const active = navigation.find(link => link.id === (route === "analysis" ? "overview" : route));
	const pending = data?.transactions.filter(row => row.status === "pending").length ?? 0;
	const syncErrors = data ? syncErrorCount(data) : 0;
	const challenges = syncJob?.status === "running" ? syncJob.challenges : [];
	const challenge = challenges[0];
	const loggedOut = (live ? !auth.data?.authenticated || workspace.expired : !signedIn) || route === "login";

	useEffect(() => {
		document.title = `${loggedOut ? "登入" : (active?.label ?? "記帳")} · em$`;
	}, [active, loggedOut]);
	useEffect(() => {
		if (!notice) return;
		const timeout = setTimeout(() => setNotice(undefined), notice.undo ? 10000 : 5500);
		return () => clearTimeout(timeout);
	}, [notice]);
	useEffect(() => {
		if (!mobile) return;
		const drawer = document.querySelector<HTMLElement>(".sidebar");
		const controls = drawer?.querySelectorAll<HTMLElement>("a, button");
		const trigger = document.querySelector<HTMLButtonElement>(".mobile-toggle");
		drawer?.querySelector<HTMLButtonElement>(".mobile-close")?.focus();
		const close = (event: KeyboardEvent) => {
			if (event.key === "Escape") setMobile(false);
			if (event.key !== "Tab" || !controls?.length) return;
			const first = controls[0];
			const last = controls[controls.length - 1];
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			}
			if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		};
		const desktop = window.matchMedia("(min-width: 971px)");
		const hideOnDesktop = () => {
			if (desktop.matches) setMobile(false);
		};
		window.addEventListener("keydown", close);
		desktop.addEventListener("change", hideOnDesktop);
		return () => {
			window.removeEventListener("keydown", close);
			desktop.removeEventListener("change", hideOnDesktop);
			trigger?.focus();
		};
	}, [mobile]);

	function notify(message: string, undo?: () => void) {
		setNotice({ message, undo, id: ++noticeId.current });
	}
	function commit(operation: (current: Workspace) => Workspace, message: string) {
		const saved = update(operation);
		notify(saved ? message : `${message}（僅保留在本次頁面）`);
	}
	async function session(next: boolean, password?: string) {
		if (live) {
			const result = next ? await api("/api/session", "POST", { password }) : await api("/api/session", "DELETE");
			syncRequest.current?.abort();
			setSyncJob(undefined);
			workspace.clear();
			queryClient.setQueryData(sessionKey, sessionSchema.parse(result));
		} else {
			try {
				localStorage.setItem(authKey, next ? "signed-in" : "signed-out");
			} catch {}
			setSignedIn(next);
		}
		setMobile(false);
		setEditor(undefined);
		setNotice(undefined);
		location.hash = next ? "/review" : "/login";
	}
	async function sync(id?: string | string[], authorize = false, range?: SyncRange) {
		if (syncLock.current || !data) return;
		if (!data.sources.some(source => syncMethods[source.id] && (authorize || source.status === "ready") && (!id || (Array.isArray(id) ? id.includes(source.id) : source.id === id)))) {
			notify(id ? "請先完成此來源的授權" : "目前沒有已授權的同步來源");
			return;
		}
		syncLock.current = true;
		setSyncing(true);
		setSyncJob(undefined);
		try {
			if (live) {
				const request = new AbortController();
				syncRequest.current = request;
				const run = await workspace.sync(id, authorize, setSyncJob, request.signal, range);
				notify(run.detail ?? `${authorize && run.result === "完成" ? "連線完成" : run.result} · 新增 ${run.count} 筆待核對記錄`);
				return;
			}
			await new Promise(resolve => setTimeout(resolve, reducedMotion ? 0 : 420));
			let imported = 0;
			let partial = false;
			const saved = update(current => {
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
			if (!syncRequest.current?.signal.aborted) notify(error instanceof Error ? error.message : "無法完成同步");
		} finally {
			syncLock.current = false;
			syncRequest.current = undefined;
			setSyncing(false);
		}
	}

	const add = () => setEditor({});
	const edit = (existing: Transaction) => setEditor({ existing });
	const repay = (advance: Transaction) => setEditor({ advance });
	if (auth.isPending)
		return (
			<main className="loading-state" role="status">
				載入中…
			</main>
		);
	if (auth.isError)
		return (
			<main className="loading-state">
				<p role="alert">無法連線至帳本</p>
				<Button onClick={() => void auth.refetch()}>重新連線</Button>
			</main>
		);
	if (loggedOut) return <Login signIn={password => session(true, password)} />;
	if (!data)
		return (
			<main className="loading-state">
				{workspace.error ? (
					<>
						<p role="alert">{workspace.error.message}</p>
						<Button onClick={workspace.reload}>重新載入</Button>
					</>
				) : (
					<p role="status">載入帳本…</p>
				)}
			</main>
		);
	let screen;
	switch (route) {
		case "overview":
			screen = <Overview data={data} add={add} />;
			break;
		case "analysis":
			screen = <SpendingAnalysis data={data} />;
			break;
		case "ledger":
			screen = <Ledger key={hash} data={data} add={add} edit={edit} repay={repay} />;
			break;
		case "flows":
			screen = (
				<Flows
					key={hash}
					data={data}
					record={edit}
					save={flow =>
						commit(
							current => ({
								...current,
								flowCases: [...(current.flowCases ?? []).filter(item => item.id !== flow.id), flow]
							}),
							"已儲存資金流向"
						)
					}
					confirm={row =>
						commit(
							current => ({
								...current,
								transactions: current.transactions.map(item => (item.id === row.id ? { ...item, status: "done", deferred: false } : item))
							}),
							"已配對本人互轉"
						)
					}
				/>
			);
			break;
		case "accounts":
			screen = (
				<Accounts
					data={data}
					save={account =>
						commit(
							current => ({
								...current,
								accounts: current.accounts.some(row => row.id === account.id)
									? current.accounts.map(row => (row.id === account.id ? { ...account, balance: row.balance } : row))
									: [...current.accounts, account]
							}),
							"已儲存帳戶"
						)
					}
				/>
			);
			break;
		case "sync":
			screen = (
				<Sources
					key={hash}
					data={data}
					update={update}
					connect={live ? workspace.setConnection : undefined}
					uploadWallet={live ? workspace.uploadWalletScreenshots : undefined}
					notify={notify}
					sync={sync}
					syncing={syncing}
					job={syncJob}
					methods={syncMethods}
				/>
			);
			break;

		case "settings":
			screen = <Settings key={hash} data={data} update={update} notify={notify} reset={live ? undefined : () => commit(seed, "已還原帳本")} syncing={syncing} />;
			break;
		default:
			screen = <Review key={hash} data={data} repay={repay} add={add} update={update} notify={notify} sync={() => sync()} syncing={syncing} />;
	}

	return (
		<PeriodProvider today={live ? localTimestamp().slice(0, 10) : DEMO_DAY}>
			<div className="workspace">
				<a
					className="skip-link"
					href="#workspace-main"
					onClick={event => {
						event.preventDefault();
						document.querySelector<HTMLElement>("#workspace-main")?.focus();
					}}
				>
					跳至主要內容
				</a>
				{mobile && <button type="button" aria-label="關閉選單" tabIndex={-1} className="nav-backdrop" onClick={() => setMobile(false)} />}
				<aside className={`sidebar ${mobile ? "sidebar-open" : ""}`} id="workspace-nav">
					<div className="sidebar-top">
						<a href="#/overview" aria-label="em$ 財務總覽" onClick={() => setMobile(false)}>
							<Brand />
						</a>
						<Button className="mobile-close" variant="icon" aria-label="關閉導覽" onClick={() => setMobile(false)}>
							關閉
						</Button>
					</div>
					<nav aria-label="主要導覽">
						{navigation.map(({ id, label }) => (
							<a
								key={id}
								href={`#/${id}`}
								aria-current={active?.id === id ? "page" : undefined}
								className={`${active?.id === id ? "nav-active" : ""} ${id === "sync" ? "nav-secondary" : ""}`}
								onClick={() => setMobile(false)}
							>
								<span>{label}</span>
								{id === "review" && pending > 0 && <span className="nav-count">{pending}</span>}
								{id === "sync" && syncErrors > 0 && (
									<span className="badge badge-warning sync-error-count" aria-label={`${syncErrors} 個排程同步失敗`}>
										{syncErrors}
									</span>
								)}
							</a>
						))}
					</nav>
					<div className="sidebar-bottom">
						<Button variant="quiet" onClick={() => void session(false).catch(error => notify(error instanceof Error ? error.message : "登出失敗"))}>
							Logout
						</Button>
					</div>
				</aside>
				<div className="work-body" inert={mobile}>
					<Button className="mobile-toggle" aria-label="開啟導覽" aria-expanded={mobile} aria-controls="workspace-nav" onClick={() => setMobile(true)}>
						選單
					</Button>
					<main className="content" id="workspace-main" tabIndex={-1}>
						{workspace.error && (
							<p className="workspace-error" role="alert">
								{workspace.error.message}
							</p>
						)}
						<AnimatePresence initial={false} mode="wait">
							<motion.div key={route} initial={false} animate={{ opacity: 1 }} exit={{ opacity: reducedMotion ? 1 : 0 }} transition={{ duration: reducedMotion ? 0 : 0.14 }}>
								<Suspense
									fallback={
										<div className="loading-state" role="status">
											載入頁面中…
										</div>
									}
								>
									<RouteContent reducedMotion={!!reducedMotion}>{screen}</RouteContent>
								</Suspense>
							</motion.div>
						</AnimatePresence>
					</main>
				</div>

				<Suspense fallback={null}>
					{editor && (
						<TransactionForm
							data={data}
							existing={editor.existing}
							advance={editor.advance}
							close={() => setEditor(undefined)}
							onPatch={(row, flow) => {
								update(current => ({
									...current,
									transactions: current.transactions.map(item => (item.id === row.id ? row : item)),
									flowCases: flow ? [...(current.flowCases ?? []).filter(item => item.id !== flow.id), flow] : current.flowCases
								}));
								setEditor(current => (current?.existing?.id === row.id ? { ...current, existing: row } : current));
							}}
							onSave={(row?: Transaction, flow?: FundFlow) => {
								commit(
									current => {
										const wallet = row && walletSources.map(id => walletAccount(current, id)).find(account => account.id === row.account);
										return {
											...current,
											accounts: wallet && !current.accounts.some(account => account.id === wallet.id) ? [...current.accounts, wallet] : current.accounts,
											transactions: row
												? current.transactions.some(item => item.id === row.id)
													? current.transactions.map(item => (item.id === row.id ? row : item))
													: [row, ...current.transactions]
												: current.transactions,
											flowCases: flow ? [...(current.flowCases ?? []).filter(item => item.id !== flow.id), flow] : current.flowCases
										};
									},
									flow ? "已儲存資金流向" : "已儲存記錄"
								);
								setEditor(undefined);
							}}
						/>
					)}
				</Suspense>
				{syncJob && challenge && (
					<SyncVerification
						key={challenge.id}
						job={syncJob.id}
						challenge={challenge}
						name={data.sources.find(source => source.id === challenge.source)?.name ?? challenge.source}
						remaining={challenges.length}
						events={syncJob.trace.find(trace => trace.source === challenge.source)?.events ?? []}
					/>
				)}
				<div className="notice-area" aria-live="polite">
					<AnimatePresence initial={false}>
						{notice && (
							<motion.div
								key={notice.id}
								className="notice"
								initial={{ opacity: 0, y: reducedMotion ? 0 : 10 }}
								animate={{ opacity: 1, y: 0 }}
								exit={{ opacity: 0 }}
								transition={{ duration: reducedMotion ? 0 : 0.16 }}
							>
								<span>{notice.message}</span>
								{notice.undo && (
									<Button
										variant="quiet"
										onClick={() => {
											notice.undo?.();
											notify("已復原核對變更");
										}}
									>
										復原
									</Button>
								)}
								<Button variant="icon" aria-label="關閉通知" onClick={() => setNotice(undefined)}>
									×
								</Button>
							</motion.div>
						)}
					</AnimatePresence>
				</div>
			</div>
		</PeriodProvider>
	);
}

function RouteContent({ children, reducedMotion }: { children: ReactNode; reducedMotion: boolean }) {
	useLayoutEffect(() => {
		window.scrollTo(0, 0);
	}, []);
	return (
		<motion.div className="route-content" initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reducedMotion ? 0 : 0.14 }}>
			{children}
		</motion.div>
	);
}

function Login({ signIn }: { signIn: (password: string) => Promise<void> }) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	return (
		<main className="grid min-h-screen place-items-center px-5">
			<form
				className="card panel login-form"
				onSubmit={event => {
					event.preventDefault();
					const password = String(new FormData(event.currentTarget).get("password") ?? "");
					setPending(true);
					setError("");
					void signIn(password)
						.catch(error => setError(error instanceof Error ? error.message : "無法登入"))
						.finally(() => setPending(false));
				}}
			>
				<Brand />
				<h1>登入</h1>
				<Field label="密碼">
					<input className="input field-control" name="password" type="password" autoComplete="current-password" required />
				</Field>
				{error && (
					<p className="form-error" role="alert">
						{error}
					</p>
				)}
				<Button variant="primary" type="submit" disabled={pending}>
					{pending ? "登入中…" : "登入"}
				</Button>
			</form>
		</main>
	);
}
