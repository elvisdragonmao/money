import { bulkEdit } from "@em-money/core/bulkEdit";
import { DEMO_DAY, localTimestamp, syncErrorCount, type FundFlow, type Transaction, type Workspace } from "@em-money/core/model";
import { walletAccount, walletSources } from "@em-money/core/walletImports";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { lazy, Suspense, useEffect, useState } from "react";
import { api, getSession, sessionSchema } from "@/api/client";
import { useWorkspace } from "@/api/useWorkspace";
import { seed } from "@/demo/seed";
import Review from "@/features/review/Review";
import { previewSyncMethods } from "@/features/sync/sourceCatalog";
import SyncVerification from "@/features/sync/SyncVerification";
import { Button } from "@/ui/components";
import { ErrorBoundary } from "@/ui/ErrorBoundary";
import { PeriodProvider } from "@/ui/Period";
import { Login, Relogin } from "./Login";
import { useHashRoute } from "./navigation";
import { NoticeArea, useNotices } from "./Notices";
import { RouteContent } from "./RouteContent";
import { Sidebar } from "./Sidebar";
import { useSyncRunner } from "./useSyncRunner";

const SpendingAnalysis = lazy(() => import("@/features/insights/SpendingAnalysis"));
const Overview = lazy(() => import("@/features/insights/Overview"));
const Flows = lazy(() => import("@/features/insights/Flows"));
const Accounts = lazy(() => import("@/features/insights/Assets").then(module => ({ default: module.Accounts })));
const Ledger = lazy(() => import("@/features/ledger/Ledger"));
const TransactionForm = lazy(() => import("@/features/ledger/TransactionForm"));
const Sources = lazy(() => import("@/features/sync/Sources"));
const Settings = lazy(() => import("@/features/settings/Settings"));

const sessionKey = ["server-session"] as const;
/** In the demo (no backend) the signed-in flag lives in localStorage. */
const demoAuthKey = "em-money-demo/session";
function loadDemoSession() {
	try {
		return localStorage.getItem(demoAuthKey) !== "signed-out";
	} catch {
		return true;
	}
}
type TransactionEdit = { existing?: Transaction; advance?: Transaction };

export function App() {
	const { hash, route, active } = useHashRoute();
	const [demoSignedIn, setDemoSignedIn] = useState(loadDemoSession);
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [editor, setEditor] = useState<TransactionEdit>();
	const { notice, notify, dismiss } = useNotices();
	const queryClient = useQueryClient();
	const reducedMotion = !!useReducedMotion();

	// A 404 or HTML response from /api/session means there is no backend: run the local demo.
	const auth = useQuery({ queryKey: sessionKey, queryFn: ({ signal }) => getSession(signal), staleTime: Infinity, retry: false });
	const live = auth.data?.backend === true;
	const syncMethods = auth.data?.syncMethods ?? previewSyncMethods;
	const workspace = useWorkspace(live ? (auth.data?.authenticated ? "live" : "closed") : auth.data === null ? "demo" : "closed");
	const { data, save: update } = workspace;
	const runner = useSyncRunner({ data, live, syncMethods, workspace, notify, reducedMotion });
	const { sync, syncing, job: syncJob } = runner;

	const pending = data?.transactions.filter(row => row.status === "pending").length ?? 0;
	const syncErrors = data ? syncErrorCount(data) : 0;
	const challenges = syncJob?.status === "running" ? syncJob.challenges : [];
	const challenge = challenges[0];
	// A session that ends while the ledger is on screen is renewed over the page instead of replacing it.
	const relogin = live && !!auth.data?.authenticated && workspace.expired && !!data && route !== "login";
	const loggedOut = (live ? !auth.data?.authenticated || (workspace.expired && !relogin) : !demoSignedIn) || route === "login";

	useEffect(() => {
		document.title = `${loggedOut ? "登入" : (active?.label ?? "記帳")} · em$`;
	}, [active, loggedOut]);

	function commit(operation: (current: Workspace) => Workspace, message: string) {
		const saved = update(operation);
		notify(saved ? message : `${message}（僅保留在本次頁面）`);
	}
	async function session(next: boolean, password?: string) {
		if (live) {
			const result = next ? await api("/api/session", "POST", { password }) : await api("/api/session", "DELETE");
			runner.reset();
			workspace.clear();
			queryClient.setQueryData(sessionKey, sessionSchema.parse(result));
		} else {
			try {
				localStorage.setItem(demoAuthKey, next ? "signed-in" : "signed-out");
			} catch {}
			setDemoSignedIn(next);
		}
		setDrawerOpen(false);
		setEditor(undefined);
		dismiss();
		// Signing in from the login page opens review; signing in on another page (a bookmark, a link) stays there.
		if (!next || route === "login") location.hash = next ? "/review" : "/login";
	}
	/** Signs in again over the current page and sends the edits made while the session was gone. */
	async function renewSession(password: string) {
		const result = await api("/api/session", "POST", { password });
		queryClient.setQueryData(sessionKey, sessionSchema.parse(result));
		const replayed = await workspace.resume();
		notify(replayed ? `已重新登入，並補存 ${replayed} 筆修改` : "已重新登入");
	}

	const add = () => setEditor({});
	const edit = (existing: Transaction) => setEditor({ existing });
	const repay = (advance: Transaction) => setEditor({ advance });
	const saveFlow = (flow: FundFlow) => (current: Workspace) => ({ ...current, flowCases: [...(current.flowCases ?? []).filter(item => item.id !== flow.id), flow] });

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
			screen = (
				<Ledger
					key={hash}
					data={data}
					add={add}
					edit={edit}
					repay={repay}
					bulkEdit={(ids, change) => {
						// Checked against the current ledger first, so an invalid change reaches the dialog as an error.
						const { changed } = bulkEdit(data, new Set(ids), change);
						commit(current => bulkEdit(current, new Set(ids), change).data, changed ? `已修改 ${changed} 筆交易` : "這些交易已經是這樣，沒有需要修改的");
					}}
				/>
			);
			break;
		case "flows":
			screen = (
				<Flows
					key={hash}
					data={data}
					record={edit}
					save={flow => commit(saveFlow(flow), "已儲存資金流向")}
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
				<Sidebar
					activeId={active?.id}
					pending={pending}
					syncErrors={syncErrors}
					open={drawerOpen}
					setOpen={setDrawerOpen}
					logout={() => void session(false).catch(error => notify(error instanceof Error ? error.message : "登出失敗"))}
				/>
				<div className="work-body" inert={drawerOpen}>
					<Button className="mobile-toggle" aria-label="開啟導覽" aria-expanded={drawerOpen} aria-controls="workspace-nav" onClick={() => setDrawerOpen(true)}>
						選單
					</Button>
					<main className="content" id="workspace-main" tabIndex={-1}>
						{workspace.error && !relogin && (
							<p className="workspace-error" role="alert">
								{workspace.error.message}
							</p>
						)}
						<AnimatePresence initial={false} mode="wait">
							<motion.div key={route} initial={false} animate={{ opacity: 1 }} exit={{ opacity: reducedMotion ? 1 : 0 }} transition={{ duration: reducedMotion ? 0 : 0.14 }}>
								<ErrorBoundary key={route}>
									<Suspense
										fallback={
											<div className="loading-state" role="status">
												載入頁面中…
											</div>
										}
									>
										<RouteContent reducedMotion={reducedMotion}>{screen}</RouteContent>
									</Suspense>
								</ErrorBoundary>
							</motion.div>
						</AnimatePresence>
					</main>
				</div>

				<ErrorBoundary>
					<Suspense fallback={null}>
						{editor && (
							<TransactionForm
								data={data}
								existing={editor.existing}
								advance={editor.advance}
								close={() => setEditor(undefined)}
								onPatch={(row, flow) => {
									update(current => ({
										...(flow ? saveFlow(flow)(current) : current),
										transactions: current.transactions.map(item => (item.id === row.id ? row : item))
									}));
									setEditor(current => (current?.existing?.id === row.id ? { ...current, existing: row } : current));
								}}
								onSave={(row?: Transaction, flow?: FundFlow) => {
									commit(
										current => {
											const wallet = row && walletSources.map(id => walletAccount(current, id)).find(account => account.id === row.account);
											return {
												...(flow ? saveFlow(flow)(current) : current),
												accounts: wallet && !current.accounts.some(account => account.id === wallet.id) ? [...current.accounts, wallet] : current.accounts,
												transactions: row
													? current.transactions.some(item => item.id === row.id)
														? current.transactions.map(item => (item.id === row.id ? row : item))
														: [row, ...current.transactions]
													: current.transactions
											};
										},
										flow ? "已儲存資金流向" : "已儲存記錄"
									);
									setEditor(undefined);
								}}
							/>
						)}
					</Suspense>
				</ErrorBoundary>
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
				{relogin && <Relogin signIn={renewSession} parked={workspace.parked} />}
				<NoticeArea notice={notice} notify={notify} dismiss={dismiss} reducedMotion={reducedMotion} />
			</div>
		</PeriodProvider>
	);
}
