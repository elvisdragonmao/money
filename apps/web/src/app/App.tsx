import {
	ArrowsClockwiseIcon,
	ArrowsLeftRightIcon,
	ArrowRightIcon,
	BookOpenIcon,
	BookBookmarkIcon,
	ChartBarIcon,
	CheckCircleIcon,
	ClipboardTextIcon,
	CloudArrowDownIcon,
	GearSixIcon,
	ListIcon,
	ReceiptIcon,
	SignOutIcon,
	SquaresFourIcon,
	WalletIcon,
	XIcon
} from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Transaction, type Workspace } from "@/data/model";
import { seed, simulateSync } from "@/data/seed";
import { useWorkspace } from "@/data/workspace";
import Review from "@/features/review/Review";
import { Brand, Button } from "@/ui/components";
import { PeriodProvider } from "@/ui/Period";

const Overview = lazy(() => import("@/features/insights/Overview"));
const Analysis = lazy(() => import("@/features/insights/Analysis"));
const Flows = lazy(() => import("@/features/insights/Flows"));
const Accounts = lazy(() =>
	import("@/features/insights/Assets").then(module => ({ default: module.Accounts }))
);
const Ledger = lazy(() => import("@/features/ledger/Ledger"));
const TransactionForm = lazy(() => import("@/features/ledger/TransactionForm"));
const Sources = lazy(() => import("@/features/sync/Sources"));
const Settings = lazy(() => import("@/features/sync/Settings"));
const McpSettings = lazy(() => import("@/features/sync/McpSettings"));
const Journal = lazy(() => import("@/features/journal/Journal"));

const navigation = [
	{ id: "overview", label: "財務總覽", icon: SquaresFourIcon },
	{ id: "review", label: "每日核對", icon: ClipboardTextIcon },
	{ id: "ledger", label: "交易明細", icon: ReceiptIcon },
	{ id: "journal", label: "複式分錄", icon: BookBookmarkIcon },
	{ id: "analysis", label: "收支分析", icon: ChartBarIcon },
	{ id: "flows", label: "資金流向", icon: ArrowsLeftRightIcon },
	{ id: "accounts", label: "帳戶與資產", icon: WalletIcon },
	{ id: "sync", label: "資料同步", icon: CloudArrowDownIcon },
	{ id: "settings", label: "設定", icon: GearSixIcon }
] as const;
type Route = (typeof navigation)[number]["id"] | "login" | "mcp";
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
type TransactionEdit = { existing?: Transaction; advance?: Transaction; hermes?: boolean };

export function App() {
	const hash = useSyncExternalStore(subscribe, getHash);
	const requested = hash.slice(2).split("?")[0];
	const route: Route =
		requested === "login" || requested === "mcp"
			? requested
			: (navigation.find(link => link.id === requested)?.id ?? "review");
	const [signedIn, setSignedIn] = useState(loadSession);
	const [mobile, setMobile] = useState(false);
	const [editor, setEditor] = useState<TransactionEdit>();
	const [syncing, setSyncing] = useState(false);
	const [notice, setNotice] = useState<{ message: string; undo?: () => void; id: number }>();
	const noticeId = useRef(0);
	const syncLock = useRef(false);
	const workspace = useWorkspace();
	const { data, save: update } = workspace;
	const reducedMotion = useReducedMotion();
	const active = navigation.find(link => link.id === (route === "mcp" ? "settings" : route));
	const pending = data.transactions.filter(row => row.status === "pending").length;
	const blocked = data.sources.filter(source => source.status === "auth").length;
	const loggedOut = !signedIn || route === "login";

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
	useEffect(() => {
		window.scrollTo(0, 0);
	}, [route]);

	function notify(message: string, undo?: () => void) {
		setNotice({ message, undo, id: ++noticeId.current });
	}
	function commit(operation: (current: Workspace) => Workspace, message: string) {
		const saved = update(operation);
		notify(saved ? message : `${message}（僅保留在本次頁面）`);
	}
	function session(next: boolean) {
		try {
			localStorage.setItem(authKey, next ? "signed-in" : "signed-out");
		} catch {
			/* Temporary session. */
		}
		setSignedIn(next);
		setMobile(false);
		setEditor(undefined);
		setNotice(undefined);
		location.hash = next ? "/review" : "/login";
	}
	async function sync(id?: string) {
		if (syncLock.current) return;
		if (!data.sources.some(source => source.status === "ready" && (!id || source.id === id))) {
			notify("目前沒有已啟用的同步來源");
			return;
		}
		syncLock.current = true;
		setSyncing(true);
		try {
			await new Promise(resolve => setTimeout(resolve, reducedMotion ? 0 : 420));
			let imported = 0;
			let partial = false;
			const saved = update(current => {
				const result = simulateSync(current, id);
				imported = result.imported;
				partial = result.data.runs[0]?.result === "部分完成";
				return result.data;
			});
			const detail = imported ? `新增 ${imported} 筆待核對記錄` : "沒有新記錄";
			notify(`同步${partial ? "部分完成" : "完成"}，${detail}${saved ? "" : "（僅保留在本次頁面）"}`);
		} finally {
			syncLock.current = false;
			setSyncing(false);
		}
	}

	const add = () => setEditor({});
	const hermes = () => setEditor({ hermes: true });
	const edit = (existing: Transaction) => setEditor({ existing });
	const repay = (advance: Transaction) => setEditor({ advance });
	if (loggedOut) return <Login signIn={() => session(true)} />;
	let screen;
	switch (route) {
		case "overview":
			screen = <Overview data={data} add={add} hermes={hermes} />;
			break;
		case "ledger":
			screen = <Ledger key={hash} data={data} add={add} edit={edit} hermes={hermes} repay={repay} />;
			break;
		case "journal":
			screen = <Journal key={hash} data={data} />;
			break;
		case "analysis":
			screen = <Analysis data={data} />;
			break;
		case "flows":
			screen = (
				<Flows
					data={data}
					repay={repay}
					hermes={hermes}
					edit={edit}
					confirm={row =>
						commit(
							current => ({
								...current,
								transactions: current.transactions.map(item =>
									item.id === row.id ? { ...item, status: "done", deferred: false } : item
								)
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
									? current.accounts.map(row => (row.id === account.id ? account : row))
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
					hermes={hermes}
					data={data}
					update={update}
					notify={notify}
					sync={sync}
					syncing={syncing}
				/>
			);
			break;
		case "mcp":
			screen = (
				<McpSettings
					data={data}
					notify={notify}
					save={mcp => commit(current => ({ ...current, mcp }), "已儲存連線設定")}
				/>
			);
			break;
		case "settings":
			screen = (
				<Settings
					key={hash}
					data={data}
					saveRules={rules => commit(current => ({ ...current, rules }), "已更新商家對照")}
					reset={() => commit(seed, "已還原帳本")}
					logout={() => session(false)}
					syncing={syncing}
				/>
			);
			break;
		default:
			screen = (
				<Review
					key={hash}
					data={data}
					hermes={hermes}
					repay={repay}
					add={add}
					update={update}
					notify={notify}
					sync={() => sync()}
					syncing={syncing}
				/>
			);
	}

	return (
		<PeriodProvider>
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
				{mobile && (
					<button
						type="button"
						aria-label="關閉選單"
						tabIndex={-1}
						className="nav-backdrop"
						onClick={() => setMobile(false)}
					/>
				)}
				<aside className={`sidebar ${mobile ? "sidebar-open" : ""}`} id="workspace-nav">
					<div className="sidebar-top">
						<a href="#/overview" aria-label="em$ 財務總覽" onClick={() => setMobile(false)}>
							<Brand />
						</a>
						<Button
							className="mobile-close"
							variant="icon"
							aria-label="關閉導覽"
							onClick={() => setMobile(false)}
						>
							<XIcon size={19} />
						</Button>
					</div>
					<nav aria-label="主要導覽">
						{navigation.map(({ id, label, icon: Icon }) => (
							<a
								key={id}
								href={`#/${id}`}
								aria-current={active?.id === id ? "page" : undefined}
								className={`${active?.id === id ? "nav-active" : ""} ${id === "sync" ? "nav-secondary" : ""}`}
								onClick={() => setMobile(false)}
							>
								<Icon size={20} weight={route === id ? "duotone" : "regular"} />
								<span>{label}</span>
								{id === "review" && pending > 0 && <span className="nav-count">{pending}</span>}
							</a>
						))}
					</nav>
					<div className="sidebar-bottom">
						<div className="user-summary">
							<span className="avatar-mark" aria-hidden="true">
								EM
							</span>
							<span className="user-name">毛哥 EM</span>
							<Button variant="quiet" className="sign-out" onClick={() => session(false)}>
								<SignOutIcon size={17} />
								登出
							</Button>
						</div>
					</div>
				</aside>
				<div className="work-body" inert={mobile}>
					<header className="topbar">
						<div className="topbar-name">
							<Button
								className="mobile-toggle"
								variant="icon"
								aria-label="開啟導覽"
								aria-expanded={mobile}
								aria-controls="workspace-nav"
								onClick={() => setMobile(!mobile)}
							>
								<ListIcon size={23} />
							</Button>
							<BookOpenIcon className="workspace-book" size={20} />
							<span>個人帳本</span>
						</div>
						<a className="sync-indicator" href="#/sync">
							<i className={`status-dot ${blocked ? "status-warn" : ""}`} />
							{syncing ? "同步中" : blocked ? `${blocked} 個來源需授權` : "查看同步狀態"}
							<ArrowRightIcon size={15} />
						</a>
					</header>
					<main className="content" id="workspace-main" tabIndex={-1}>
						<Suspense
							fallback={
								<div className="loading-state" role="status">
									<ArrowsClockwiseIcon className="spinning" size={23} />
									載入頁面中…
								</div>
							}
						>
							{screen}
						</Suspense>
					</main>
				</div>
				<Suspense fallback={null}>
					{editor && (
						<TransactionForm
							data={data}
							existing={editor.existing}
							advance={editor.advance}
							hermes={editor.hermes}
							close={() => setEditor(undefined)}
							onSave={row => {
								commit(
									current => ({
										...current,
										transactions: current.transactions.some(item => item.id === row.id)
											? current.transactions.map(item => (item.id === row.id ? row : item))
											: [row, ...current.transactions]
									}),
									row.status === "waiting"
										? "已儲存至等待入帳"
										: row.kind === "repayment"
											? "已登記回款"
											: "已儲存記錄"
								);
								setEditor(undefined);
							}}
						/>
					)}
				</Suspense>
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
								<CheckCircleIcon size={21} className="positive" />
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
									<XIcon size={17} />
								</Button>
							</motion.div>
						)}
					</AnimatePresence>
				</div>
			</div>
		</PeriodProvider>
	);
}

function Login({ signIn }: { signIn: () => void }) {
	return (
		<main className="login-page">
			<section className="login-area">
				<Brand />
				<div className="login-content">
					<h1>登入個人帳本</h1>

					<Button variant="primary" onClick={signIn}>
						登入 <ArrowRightIcon size={18} />
					</Button>
				</div>
			</section>
			<div className="login-art" aria-hidden="true">
				<div className="login-plot">
					<div className="login-step one" />
					<div className="login-step two" />
					<div className="login-step three" />
					<div className="login-step four" />
					<div className="login-step five" />
				</div>
			</div>
		</main>
	);
}
