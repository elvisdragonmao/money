import { flowCode } from "@em-money/core/flowNumbers";
import { reapplyRules } from "@/features/review/reapplyRules";
import AdvanceLinkFields from "@/features/flows/AdvanceLinkFields";
import { fundingChange } from "@em-money/core/funding";
import { resolveSubcategory } from "@em-money/core/categories";
import DayMealTimeline from "./DayMealTimeline";
import CategoryFields from "@/ui/CategoryFields";
import { usePageSize } from "@/ui/hooks/usePageSize";
import { investmentLabels } from "@em-money/core/investments";
import { flowsFor, linkOf } from "@em-money/core/fundFlows";
import {
	ArrowsClockwiseIcon,
	ArrowsLeftRightIcon,
	ArrowRightIcon,
	CheckIcon,
	ClockIcon,
	CoffeeIcon,
	ForkKnifeIcon,
	FunnelSimpleIcon,
	LinkSimpleIcon,
	PencilSimpleIcon,
	ReceiptIcon,
	TagIcon,
	TrainIcon,
	WalletIcon,
	XIcon
} from "@phosphor-icons/react";
import { Fragment, useEffect, useRef, useState } from "react";
import {
	type Account,
	type FundFlow,
	transactionCurrency,
	getPayment,
	matchKeyword,
	normalizeKeyword,
	paymentChoices,
	type Rule,
	totals,
	isFlowTransfer,
	kindLabels,
	meals,
	money,
	reviewLabels,
	shortDate,
	type Transaction,
	transactionSchema,
	type Workspace
} from "@em-money/core/model";
import {
	AccountName,
	AddButton,
	Badge,
	Button,
	Checkbox,
	Empty,
	Field,
	Glyph,
	kindIcon,
	type Notify,
	PageHead,
	Pagination,
	Search,
	Select,
	useDismissDetails,
	onRowToggle,
	TextInput,
	Table
} from "@/ui/components";

import MealEditor from "@/features/review/MealEditor";
import RuleBook from "@/features/review/RuleBook";
import { inRange, PeriodPicker, preset, usePeriod } from "@/ui/Period";
import EntryDetail, { InvoiceDetail } from "@/features/ledger/EntryDetail";
import { PanelTitle } from "@/ui/components";

import { recognitionGaps, reviewGroup, type ReviewView, reviewViews } from "@/features/review/reviewQueue";

const reviewInfo = {
	category: { icon: TagIcon, tone: "grey" },
	transfer: { icon: ArrowsLeftRightIcon, tone: "blue" },
	advance: { icon: WalletIcon, tone: "purple" },
	meal: { icon: ForkKnifeIcon, tone: "amber" },
	match: { icon: LinkSimpleIcon, tone: "green" },
	invoice: { icon: ReceiptIcon, tone: "blue" }
};

const pendingMeal = (row: Transaction) => row.status === "pending" && row.review === "meal";
const categoryIcons = { 餐飲: CoffeeIcon, 交通: TrainIcon, 日用: ReceiptIcon, 訂閱: ReceiptIcon };
function detailText(row: Transaction, accounts: Account[]) {
	if (row.skip) return "已標記未用餐";
	if (row.kind === "transfer" && row.peer) return `本人互轉 → ${accounts.find(account => account.id === row.peer?.account)?.name ?? "另一帳戶"}`;
	if (row.investmentAction && !row.category) return investmentLabels[row.investmentAction];
	if (isFlowTransfer(row)) return "本人互轉";
	if (row.kind === "advance") return `應收 ${money(row.amount - (row.own ?? 0), accounts.find(account => account.id === row.account)?.currency)}`;
	if (row.category) return [row.category, row.subcategory ?? row.meal].filter(Boolean).join(" / ");
	return kindLabels[row.kind];
}

type ReviewProps = {
	data: Workspace;
	update: (fn: (data: Workspace) => Workspace) => boolean;
	notify: Notify;
	add: () => void;

	repay: (row: Transaction) => void;
	sync: () => void;
	syncing: boolean;
};

export default function Review({ data, update, notify, add, repay }: ReviewProps) {
	const params = new URLSearchParams(location.hash.split("?")[1]);
	const requested = params.get("view") as ReviewView;
	const [view, setView] = useState<ReviewView>(Object.hasOwn(reviewViews, requested) ? requested : "open");
	const status = view === "waiting" ? "waiting" : view === "done" ? "done" : "pending";
	const { period, today, setPeriod } = usePeriod();
	const [query, setQuery] = useState("");
	const [type, setType] = useState("");
	const [accountId, setAccountId] = useState("");
	const [selected, setSelected] = useState<string[]>([]);
	const [open, setOpen] = useState<string[]>(() => {
		const item = params.get("item");
		return item ? [item] : [];
	});
	const [page, setPage] = useState(0);
	const [pageSize, setPageSize] = usePageSize();
	// A link to a processed row outside the period moves the period to that row's month.
	const linkedItem = params.get("item");
	useEffect(() => {
		const row = linkedItem && data.transactions.find(item => item.id === linkedItem);
		if (row && row.status === "done" && !inRange(row.date, period)) setPeriod(preset("month", row.date));
		// Only when the link is opened, not whenever the period changes afterwards.
	}, [linkedItem]);
	const filter = useRef<HTMLDetailsElement>(null);
	useDismissDetails(filter);
	const { accounts, transactions } = data;
	const latestSync = data.runs[0]?.date;
	const flows = flowsFor(data);

	// Unfinished rows are listed whatever the period, matching the sidebar count; 已處理 follows the period.
	const cases = transactions.filter(row => (row.status !== "done" || row.review) && (row.status !== "done" || inRange(row.date, period)));
	const gaps = new Map(cases.map(row => [row.id, recognitionGaps(row, flows)]));
	const group = (row: Transaction) => reviewGroup(row, gaps.get(row.id) ?? []);
	const confirmable = (row: Transaction) => group(row) === "audit";
	const counts = Object.fromEntries(Object.keys(reviewViews).map(key => [key, cases.filter(row => (key === "open" ? row.status === "pending" : group(row) === key)).length]));
	const weekly = totals(
		transactions.filter(row => inRange(row.date, preset("week", today))),
		accounts,
		data.flowCases
	);

	const visible = cases
		.filter(row => {
			const account = accounts.find(item => item.id === row.account);
			const terms = [row.name, row.raw, row.memo, row.category, row.subcategory ?? row.meal, account?.name, linkOf(row, flows)?.id].filter(Boolean).join(" ").toLowerCase();
			return (
				(view === "open" ? row.status === "pending" : group(row) === view || (row.status === "pending" && open.includes(row.id) && ["todo", "audit"].includes(view))) &&
				(!type || row.review === type) &&
				(!accountId || row.account === accountId) &&
				terms.includes(query.trim().toLowerCase())
			);
		})
		.toSorted((a, b) => b.date.localeCompare(a.date));
	const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / pageSize) - 1));
	const rows = visible.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
	const available = rows.filter(confirmable).map(row => row.id);
	const checked = available.filter(id => selected.includes(id));
	const isAll = available.length > 0 && checked.length === available.length;
	const allExpanded = rows.length > 0 && rows.every(row => open.includes(row.id));
	function toggleRow(id: string) {
		setOpen(items => (items.includes(id) ? items.filter(item => item !== id) : [...items, id]));
	}

	function changeStatus(next: ReviewView) {
		setView(next);
		setType("");
		setAccountId("");
		setSelected([]);
		setOpen([]);
		setPage(0);
	}
	function refreshFilter() {
		setSelected([]);
		setOpen([]);
		setPage(0);
	}
	function replaceRows(next: Transaction[], feedback: string, rule?: Rule, flow?: FundFlow, silent = false, addedFlows: FundFlow[] = []) {
		const edits = new Map(next.map(row => [row.id, row]));
		// The server marks saved synced rows `manual: false`, so that flag is not part of "unchanged since this edit".
		const comparable = (row: Transaction) => JSON.stringify({ ...transactionSchema.parse(row), manual: undefined });
		function matchesEdit(row: Transaction) {
			const expected = edits.get(row.id);
			return row === expected || (!!expected && comparable(row) === comparable(expected));
		}
		const previous = new Map(transactions.filter(row => edits.has(row.id)).map(row => [row.id, row]));
		const previousRule = rule && data.rules.find(item => item.id === rule.id);
		const previousFlow = flow && data.flowCases?.find(item => item.id === flow.id);
		const saved = update(current => ({
			...current,
			rules: rule ? [rule, ...current.rules.filter(item => item.id !== rule.id)] : current.rules,
			transactions: current.transactions.map(row => edits.get(row.id) ?? row),
			flowCases: addedFlows.length ? [...(current.flowCases ?? []), ...addedFlows] : flow ? [...(current.flowCases ?? []).filter(item => item.id !== flow.id), flow] : current.flowCases
		}));
		if (silent) return;
		setSelected(ids => ids.filter(id => !edits.has(id)));
		setOpen(items => items.filter(id => !edits.has(id)));
		notify(saved ? feedback : `${feedback}（僅保留在本次頁面）`, () => {
			update(current => {
				const origin = flow && current.transactions.find(row => row.id === flow.origin);
				const undoFlow =
					flow &&
					origin &&
					matchesEdit(origin) &&
					current.flowCases?.some(item => item.id === flow.id && JSON.stringify({ ...item, number: undefined }) === JSON.stringify({ ...flow, number: undefined })) &&
					(previousFlow || !current.transactions.some(row => row.id !== origin.id && row.flowLink?.id === flow.id));
				const restoredRows = current.transactions.map(row => {
					if (flow && row.id === flow.origin && !undoFlow) return row;
					return matchesEdit(row) ? (previous.get(row.id) ?? row) : row;
				});
				return {
					...current,
					rules:
						rule && current.rules.some(item => item.id === rule.id && JSON.stringify(item) === JSON.stringify(rule))
							? [...current.rules.filter(item => item.id !== rule.id), ...(previousRule ? [previousRule] : [])]
							: current.rules,
					transactions: restoredRows,
					flowCases: (undoFlow ? [...(current.flowCases ?? []).filter(item => item.id !== flow!.id), ...(previousFlow ? [previousFlow] : [])] : current.flowCases)?.filter(
						item => !addedFlows.some(added => added.id === item.id) || restoredRows.some(row => row.flowLink?.id === item.id)
					)
				};
			});
		});
	}
	function removeDraft(draft: Transaction) {
		const saved = update(current => ({
			...current,
			transactions: current.transactions.filter(row => row.id !== draft.id || row.status !== "waiting")
		}));
		setOpen([]);
		notify(saved ? "已刪除暫存" : "已刪除暫存（僅保留在本次頁面）", () => {
			update(current => (current.transactions.some(row => row.id === draft.id) ? current : { ...current, transactions: [draft, ...current.transactions] }));
		});
	}
	function confirm(items: Transaction[]) {
		const next = items.filter(confirmable).map(row => ({ ...row, status: "done" as const, deferred: false }));
		if (next.length) replaceRows(next, next.length === 1 ? `已核對「${next[0].name}」` : `已核對 ${next.length} 筆記錄`);
	}

	return (
		<>
			<PageHead title="每日核對">
				<AddButton onClick={add} />
			</PageHead>
			<div className="review-weekly" aria-label="核對概況">
				<section className="stat-card">
					<span>本週已確認支出</span>
					<strong>{money(weekly.expense)}</strong>
				</section>
			</div>
			<section className="panel review-panel" aria-label="核對清單">
				<PanelTitle actions={<PeriodPicker />}>核對表</PanelTitle>
				<div className="review-toolbar">
					<div className="underline-tabs" aria-label="核對狀態">
						{(Object.entries(reviewViews) as [ReviewView, string][]).map(([key, label]) => (
							<button key={key} type="button" className={view === key ? "active" : ""} onClick={() => changeStatus(key)} aria-pressed={view === key}>
								{label}
								<span className="tab-count">{counts[key]}</span>
							</button>
						))}
					</div>
					<div className="toolbar-controls">
						<Button className="expand-all-review" variant="quiet" disabled={!rows.length} onClick={() => setOpen(allExpanded ? [] : rows.map(row => row.id))}>
							{allExpanded ? "收合明細" : "展開明細"}
						</Button>
						<Search
							aria-label="搜尋核對記錄"
							placeholder="搜尋交易…"
							value={query}
							onChange={event => {
								setQuery(event.target.value);
								refreshFilter();
							}}
						/>
						<details className="filter-menu" ref={filter}>
							<summary className={`control control-default ${type || accountId ? "filter-active" : ""}`}>
								<FunnelSimpleIcon size={17} />
								篩選{(type || accountId) && <span className="filter-dot" />}
							</summary>
							<div className="filter-popover">
								<Field label="建議類型">
									<Select
										value={type}
										onChange={event => {
											setType(event.target.value);
											refreshFilter();
										}}
									>
										<option value="">全部類型</option>
										{Object.entries(reviewLabels).map(([key, value]) => (
											<option value={key} key={key}>
												{value}
											</option>
										))}
									</Select>
								</Field>
								<Field label="帳戶">
									<Select
										value={accountId}
										onChange={event => {
											setAccountId(event.target.value);
											refreshFilter();
										}}
									>
										<option value="">全部帳戶</option>
										{accounts.map(account => (
											<option value={account.id} key={account.id}>
												{account.name}
											</option>
										))}
									</Select>
								</Field>
								<Button
									variant="quiet"
									onClick={() => {
										setType("");
										setAccountId("");
										refreshFilter();
										filter.current?.removeAttribute("open");
									}}
								>
									清除篩選
								</Button>
							</div>
						</details>
					</div>
				</div>
				{checked.length > 0 && (
					<div className="bulk-bar">
						<span>已選取 {checked.length} 筆</span>
						<Button variant="quiet" onClick={() => setSelected([])}>
							取消選取
						</Button>
						<Button variant="primary" onClick={() => confirm(rows.filter(row => checked.includes(row.id)))}>
							<CheckIcon size={15} weight="bold" />
							確認選取
						</Button>
					</div>
				)}
				{rows.length ? (
					<div className="table-scroll review-scroll">
						<Table className="review-table">
							<thead>
								<tr>
									{status === "pending" && (
										<th scope="col" className="col-check">
											<Checkbox
												aria-label="選取本頁可核對項目"
												checked={isAll}
												mixed={!isAll && checked.length > 0}
												disabled={!available.length}
												onChange={() => setSelected(isAll ? [] : available)}
											/>
										</th>
									)}
									<th scope="col" className="col-date">
										日期
									</th>
									<th scope="col" className="col-detail">
										項目與明細
									</th>
									<th scope="col" className="col-suggestion">
										{status === "waiting" ? "記錄狀態" : view === "todo" ? "未辨識欄位" : "建議處理"}
									</th>
									<th scope="col" className="col-flow">
										流向 ID
									</th>
									<th className="col-account" scope="col">
										帳戶
									</th>
									<th scope="col" className="col-state">
										狀態
									</th>
									<th scope="col" className="col-amount">
										金額
									</th>
									<th scope="col" className="col-action">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{rows.map(row => {
									const account = accounts.find(item => item.id === row.account);
									const info = row.review ? reviewInfo[row.review] : undefined;
									const Icon =
										row.review && row.review !== "category" ? reviewInfo[row.review].icon : (row.category && categoryIcons[row.category as keyof typeof categoryIcons]) || kindIcon[row.kind];
									const isOpen = open.includes(row.id);
									const unresolved = gaps.get(row.id) ?? [];
									const link = linkOf(row, flows);
									return (
										<Fragment key={row.id}>
											<tr
												className={`review-row clickable-row ${isOpen ? "expanded-row" : ""} ${checked.includes(row.id) ? "selected-row" : ""}`}
												onClick={event => onRowToggle(event, () => toggleRow(row.id))}
											>
												{status === "pending" && (
													<td className="col-check">
														{confirmable(row) && (
															<Checkbox
																aria-label={`選取 ${row.name}`}
																checked={checked.includes(row.id)}
																onChange={event => setSelected(ids => (event.target.checked ? [...ids, row.id] : ids.filter(id => id !== row.id)))}
															/>
														)}
													</td>
												)}
												<td className="col-date">
													<time dateTime={row.date}>{shortDate(row.date)}</time>
												</td>
												<td className="col-detail">
													<div className="row-identity">
														<Glyph tone={info?.tone}>
															<Icon size={18} weight="duotone" />
														</Glyph>
														<div>
															<button type="button" className="row-name review-name" aria-expanded={isOpen} aria-controls={isOpen ? `edit-${row.id}` : undefined} onClick={() => toggleRow(row.id)}>
																{row.name}
															</button>

															<span className="narrow-row-meta">
																{shortDate(row.date)} · {pendingMeal(row) ? "—" : row.externalCurrency ? "他人代墊" : (account?.name ?? "—")}
															</span>
														</div>
													</div>
												</td>
												<td className="col-suggestion">
													<div className="suggestion">
														{unresolved.length > 0 && view !== "todo" && <Badge tone="amber">未辨識</Badge>}
														{!unresolved.length && info && <Badge tone={info.tone}>{reviewLabels[row.review!]}</Badge>}

														<span className="suggestion-text">{unresolved.length ? unresolved.join("、") : row.status === "waiting" ? "等待來源明細" : detailText(row, accounts)}</span>
													</div>
												</td>
												<td className="col-flow">
													{link ? (
														<a
															className="flow-id-link"
															title={flowCode(flows.find(flow => flow.id === link.id))}
															href={`#/flows?item=${encodeURIComponent(flowCode(flows.find(flow => flow.id === link.id)))}`}
														>
															<span className="narrow-flow-label">流向 ID </span>
															{flowCode(flows.find(flow => flow.id === link.id))}
														</a>
													) : (
														"—"
													)}
												</td>
												<td className="col-account">{pendingMeal(row) ? "—" : row.externalCurrency ? "他人代墊" : <AccountName account={account} />}</td>
												<td className="col-state">
													<span>{reviewViews[group(row)]}</span>
												</td>
												<td className="col-amount">
													<span className={row.kind === "income" || row.kind === "repayment" ? "positive" : ""}>{!row.amount ? "—" : money(row.amount, transactionCurrency(row, accounts))}</span>
												</td>
												<td className="col-action">
													<div className="row-actions">
														{confirmable(row) && (
															<Button variant="confirm" aria-label={`確認 ${row.name}`} title="確認建議" onClick={() => confirm([row])}>
																<CheckIcon size={17} weight="bold" />
															</Button>
														)}
														<Button
															variant={!isOpen && pendingMeal(row) ? "default" : "icon"}
															className={!isOpen && pendingMeal(row) ? "row-resolve" : ""}
															aria-label={`${isOpen ? "收合" : "編輯"} ${row.name}`}
															aria-expanded={isOpen}
															aria-controls={isOpen ? `edit-${row.id}` : undefined}
															title={isOpen ? "收合" : row.review === "meal" ? "補記餐費" : "編輯或查看明細"}
															onClick={() => toggleRow(row.id)}
														>
															{isOpen ? <XIcon size={17} /> : pendingMeal(row) ? "處理" : <PencilSimpleIcon size={17} />}
														</Button>
													</div>
												</td>
											</tr>
											{isOpen && (
												<tr className="inline-row">
													<td colSpan={status === "pending" ? 9 : 8}>
														{row.review === "meal" ? (
															<MealEditor
																row={row}
																data={data}
																className="inline-editor"
																cancel={() => toggleRow(row.id)}
																reopen={() => replaceRows([{ ...row, status: "pending", skip: false }], "已移回待核對")}

																save={(next, flow) => replaceRows([next], next.skip ? "已標記未用餐" : "已記錄餐費", undefined, flow)}
															/>
														) : (
															<ReviewEditor
																row={row}
																accounts={accounts}
																data={data}
																repay={repay}
																onClose={() => toggleRow(row.id)}
																onDelete={() => removeDraft(row)}
																onUnpair={() => {
																	const id = row.flowLink?.id;
																	update(current => ({
																		...current,
																		transactions: current.transactions.map(item =>
																			id && item.flowLink?.id === id
																				? { ...item, peer: item.flowLink?.side === "pair" ? undefined : item.peer, flowLink: undefined, unlinkedFlow: true, review: "category" as const }
																				: item
																		),
																		flowCases: current.flowCases?.filter(flow => flow.id !== id || !flow.automatic)
																	}));
																	setOpen([]);
																	notify("已取消互轉配對");
																}}

																onSave={(next, text, rule, flow) => replaceRows([next], text, rule, flow)}
															/>
														)}
													</td>
												</tr>
											)}
										</Fragment>
									);
								})}
							</tbody>
						</Table>
					</div>
				) : (
					<Empty
						text={query || type || accountId ? "沒有符合條件的記錄" : status === "pending" ? "目前沒有待核對的項目" : `沒有${reviewViews[view]}的記錄`}
						action={
							(query || type || accountId) && (
								<Button
									onClick={() => {
										setQuery("");
										setType("");
										setAccountId("");
										refreshFilter();
									}}
								>
									清除搜尋與篩選
								</Button>
							)
						}
					/>
				)}
				<Pagination
					count={visible.length}
					page={currentPage}
					size={pageSize}
					onSizeChange={size => {
						setPageSize(size);
						setPage(0);
						setOpen([]);
						setSelected([]);
					}}
					onChange={index => {
						setPage(index);
						setOpen([]);
						setSelected([]);
					}}
				/>
			</section>
			<div className="review-foot">
				<span>
					<ArrowsClockwiseIcon size={16} />
					{latestSync ? `最近同步 ${shortDate(latestSync.slice(0, 10))} ${latestSync.slice(11)}` : "尚未同步"}
				</span>
				<a href="#/sync">
					查看同步紀錄 <ArrowRightIcon size={15} />
				</a>
			</div>
			<RuleBook
				data={data}
				canReapply={!open.length}
				reapply={() => {
					const result = reapplyRules(data);
					const message = `已檢查 ${result.checked} 筆未核對交易，符合規則 ${result.matched} 筆，更新 ${result.changed} 筆`;
					if (result.changed)
						replaceRows(
							result.transactions.filter((row, index) => row !== data.transactions[index]),
							message,
							undefined,
							undefined,
							false,
							result.newFlows
						);
					else notify(message);
				}}
				save={rules => {
					update(current => ({ ...current, rules }));
					notify("已更新辨識規則");
				}}
			/>
		</>
	);
}

function ReviewEditor({
	row,
	accounts,
	data,
	repay,
	onClose,
	onDelete,
	onUnpair,
	onSave
}: {
	row: Transaction;
	accounts: Account[];
	data: Workspace;
	repay: (row: Transaction) => void;
	onClose: () => void;
	onDelete: () => void;
	onUnpair: () => void;
	onSave: (row: Transaction, message: string, rule?: Rule, flow?: FundFlow) => void;
}) {
	const [categoryValue, setCategoryValue] = useState(row.category);
	const [subcategoryValue, setSubcategoryValue] = useState(row.autoSubcategory ? "auto" : (row.subcategory ?? row.meal));
	const [error, setError] = useState("");
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [remember, setRemember] = useState(false);
	const pending = row.status === "pending";
	const transfer = isFlowTransfer(row) || (row.kind === "transfer" && (!row.investmentAction || ["deposit", "withdrawal"].includes(row.investmentAction)));
	const advance = row.kind === "advance" || row.kind === "split";
	const linked = row.flowLink && linkOf(row, flowsFor(data));
	const merchant = !transfer && (!row.investmentAction || row.kind === "income") && (row.review === "category" || row.review === "match" || (row.kind === "expense" && !row.category));
	const payment = getPayment(row, accounts, data.rules);
	const existingRule = matchKeyword([row.name, row.raw, ...Object.values(row.bankFields ?? {})].filter(Boolean).join(" "), data.rules, "merchant");
	const ownCurrency = accounts.find(account => account.id === row.account)?.currency;
	function persist(form: HTMLFormElement, confirm = false) {
		const fields = new FormData(form);
		const category = fields.has("category") ? fields.get("category") || undefined : row.category;
		const child = fields.has("subcategory") ? String(fields.get("subcategory") ?? "") : (row.subcategory ?? row.meal);
		const subcategory = resolveSubcategory(category as string | undefined, child, row.time, data);
		const meal = category === "餐飲" && meals.includes(subcategory as Transaction["meal"] & string) ? subcategory : undefined;
		const name = String(fields.get("name") ?? row.name);
		if (confirm && pending && fields.has("counterparty") && !String(fields.get("counterparty")).trim()) {
			setError("請填寫代墊對象。");
			return;
		}
		const peer =
			transfer && fields.get("peer")
				? {
						...row.peer,
						account: String(fields.get("peer")),
						amount: Number(fields.get("peerAmount")),
						date: row.peer?.date ?? row.date
					}
				: row.peer;
		if (peer && accounts.find(account => account.id === peer.account)?.currency === ownCurrency && peer.amount !== row.amount) {
			setError("同幣別轉帳的轉入與轉出金額須相同。");
			return;
		}
		const parsed = transactionSchema.safeParse({
			...row,
			name,
			category,
			subcategory,
			autoSubcategory: category === "餐飲" && child === "auto",
			meal,
			memo: String(fields.get("memo") ?? row.memo ?? ""),
			peer,
			own: fields.get("own") ? Number(fields.get("own")) : row.own,
			counterparty: fields.has("counterparty") ? String(fields.get("counterparty")).trim() || undefined : row.counterparty,
			flowLink: linked || undefined,
			skip: false,
			payment: String(fields.get("payment") ?? row.payment ?? "") || undefined,
			deferred: pending ? false : row.deferred,
			status: confirm && pending ? "done" : row.status
		});
		if (!parsed.success) {
			setError("請確認名稱、金額與配對欄位。");
			return;
		}
		const keyword = String(fields.get("keyword") ?? "").trim();
		if (remember && !keyword) {
			setError("請填寫符合備註的關鍵字。");
			return;
		}
		const prior = data.rules.find(rule => (rule.kind ?? "merchant") === "merchant" && normalizeKeyword(rule.keyword) === normalizeKeyword(keyword));
		const rule: Rule | undefined =
			remember && keyword
				? {
						id: prior?.id ?? crypto.randomUUID(),
						kind: "merchant",
						keyword,
						name: parsed.data.name,
						category: parsed.data.category ?? "其他",
						meal: undefined,
						applySubcategory: parsed.data.category !== "餐飲" || fields.get("ruleSubcategory") === "on",
						subcategory: parsed.data.category !== "餐飲" || fields.get("ruleSubcategory") === "on" ? parsed.data.subcategory : undefined
					}
				: undefined;
		const funding = fundingChange(parsed.data, fields, data);
		setError(funding.error ?? "");
		if (funding.error) return;
		if (confirm && recognitionGaps({ ...funding.row, status: "pending" }, [...flowsFor(data).filter(item => item.id !== funding.flow?.id), ...(funding.flow ? [funding.flow] : [])]).length) {
			setError("請先補齊未辨識欄位。");
			return;
		}
		if (confirm) onSave(funding.row, `已核對「${funding.row.name}」`, rule, funding.flow);
		else onSave(funding.row, "已儲存修改", rule, funding.flow);
	}

	return (
		<form
			className="inline-editor"
			id={`edit-${row.id}`}
			onSubmit={event => {
				event.preventDefault();
				persist(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "confirm");
			}}
		>
			{((advance && row.status === "done") || (transfer && linked)) && <EntryDetail row={row} data={data} repay={repay} />}
			{row.invoice && <InvoiceDetail row={row} />}
			{merchant && (
				<dl className="entry-evidence">
					<div>
						<dt>交易日</dt>
						<dd>{row.date}</dd>
					</div>
					<div>
						<dt>入帳日</dt>
						<dd>{row.posted ?? "—"}</dd>
					</div>
					<div>
						<dt>結帳方式</dt>
						<dd>{payment.channel}</dd>
					</div>
					<div>
						<dt>扣款來源</dt>
						<dd>{payment.source}</dd>
					</div>
				</dl>
			)}
			{transfer && row.peer && (
				<div className="inline-pair">
					<div>
						<span>轉出</span>
						<AccountName account={accounts.find(account => account.id === row.account)} />
						<strong>−{money(row.amount, ownCurrency)}</strong>
					</div>
					<ArrowRightIcon size={20} />
					<div>
						<span>轉入</span>
						<AccountName account={accounts.find(account => account.id === row.peer?.account)} />
						<strong>+{money(row.peer.amount, accounts.find(account => account.id === row.peer?.account)?.currency)}</strong>
					</div>
				</div>
			)}
			{row.review === "category" && row.raw && (
				<p className="inline-context">
					<ReceiptIcon size={17} />
					{row.raw}
				</p>
			)}
			{row.review === "match" && row.memo && (
				<p className="inline-context">
					<LinkSimpleIcon size={17} />
					{row.memo}
					{row.posted && ` · ${shortDate(row.posted)} 入帳`}
				</p>
			)}
			{row.status === "waiting" && (
				<p className="inline-context">
					<ClockIcon size={17} />
					{row.memo || "等待同步到對應的來源明細。"}
				</p>
			)}
			<div className="inline-fields">
				<Field label={merchant && !row.investmentAction ? "商店名稱" : "交易名稱"}>
					<TextInput name="name" defaultValue={row.name} required />
				</Field>
				{transfer && (!linked || row.peer) ? (
					<>
						<Field label="轉入帳戶">
							<Select name="peer" defaultValue={row.peer?.account ?? ""} required>
								<option value="" disabled>
									選擇帳戶
								</option>
								{accounts
									.filter(account => account.id !== row.account)
									.map(account => (
										<option key={account.id} value={account.id}>
											{account.name}
										</option>
									))}
							</Select>
						</Field>
						<Field label="轉入金額">
							<TextInput name="peerAmount" type="number" min="0.01" step="any" defaultValue={row.peer?.amount ?? row.amount} required />
						</Field>
					</>
				) : advance ? (
					<>
						{!linked && (
							<Field label="代墊對象">
								<TextInput name="counterparty" defaultValue={row.counterparty} required={pending} />
							</Field>
						)}
						<Field label={`個人自付（${ownCurrency ?? "TWD"}）`}>
							<TextInput name="own" type="number" min="0" max={row.amount} step="any" defaultValue={row.own} required={pending && !linked} />
						</Field>
					</>
				) : null}
				{!transfer && (!row.investmentAction || row.kind === "income") && (
					<CategoryFields
						data={data}
						category={categoryValue}
						subcategory={subcategoryValue}
						onChange={(category, subcategory) => {
							setCategoryValue(category);
							setSubcategoryValue(subcategory);
						}}
					/>
				)}
				{(categoryValue === "餐飲" || row.category === "餐飲") && row.kind !== "income" && <DayMealTimeline data={data} row={row} />}

				{merchant && (
					<Field label="結帳方式">
						<Select name="payment" defaultValue={row.payment ?? ""}>
							<option value="">自動辨識 · {payment.channel}</option>
							{[...new Set([...paymentChoices, ...(row.payment ? [row.payment] : [])])].map(choice => (
								<option key={choice}>{choice}</option>
							))}
						</Select>
					</Field>
				)}
				<Field label="備註">
					<TextInput name="memo" defaultValue={row.memo} />
				</Field>
			</div>
			{!transfer && !row.investmentAction && <AdvanceLinkFields row={row} data={data} />}
			{merchant && (
				<div className="remember-rule">
					<label className="check-label">
						<Checkbox checked={remember} onChange={event => setRemember(event.target.checked)} />
						記住商家名稱與分類
					</label>
					{remember && (
						<>
							<Field label="符合備註的關鍵字">
								<TextInput name="keyword" defaultValue={existingRule?.keyword ?? ""} placeholder="例如 FAMI" required maxLength={75} />
							</Field>
							{categoryValue === "餐飲" && (
								<label className="check-label">
									<Checkbox name="ruleSubcategory" defaultChecked={existingRule?.applySubcategory} disabled={!subcategoryValue || subcategoryValue === "auto"} />
									固定套用子分類
								</label>
							)}
						</>
					)}
				</div>
			)}
			{remember && <p className="inline-context">關鍵字符合交易名稱或原始備註時，套用商家名稱與分類；餐飲僅在勾選「固定套用子分類」時固定餐次或品項。</p>}
			{error && (
				<p className="form-error" role="alert">
					{error}
				</p>
			)}
			{confirmDelete && <p className="inline-context">刪除這筆尚未入帳的暫存？</p>}
			<div className="form-actions">
				<Button variant="quiet" onClick={confirmDelete ? () => setConfirmDelete(false) : onClose}>
					取消
				</Button>
				{row.status === "waiting" && (
					<Button variant="danger" onClick={confirmDelete ? onDelete : () => setConfirmDelete(true)}>
						{confirmDelete ? "確認刪除暫存" : "刪除暫存"}
					</Button>
				)}

				{pending && transfer && (
					<Button onClick={row.flowLink ? onUnpair : () => onSave({ ...row, kind: "expense", review: "category", category: undefined, peer: undefined }, "已退回分類核對")}>取消配對建議</Button>
				)}
				{row.status === "done" && <Button onClick={() => onSave({ ...row, status: "pending", skip: false }, "已移回待核對")}>移回待核對</Button>}
				<Button variant="primary" type="submit" disabled={confirmDelete}>
					儲存
				</Button>
				{pending && (
					<Button value="confirm" variant="default" type="submit" disabled={confirmDelete}>
						確認核對
					</Button>
				)}
			</div>
		</form>
	);
}
