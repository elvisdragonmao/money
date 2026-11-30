import { missingMeals } from "@em-money/core/missingMeals";
import { flowCode } from "@em-money/core/flowNumbers";
import { reapplyRules } from "@/features/review/reapplyRules";
import AdvanceLinkFields from "@/features/flows/AdvanceLinkFields";
import { fundingChange } from "@em-money/core/funding";
import { categoryNames, resolveSubcategory, subcategoriesOf } from "@em-money/core/categories";
import { isOpenReview, matchesReviewFilter, transactionTypes } from "./reviewFilters";
import DayMealTimeline from "./DayMealTimeline";
import ReviewEditor from "./ReviewEditor";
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
	accountLabel,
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
	if (row.cancelled) return "交易已取消，不計入收支";
	if (row.skip) return "已標記未用餐";
	if (row.kind === "transfer" && row.peer) return `本人互轉 → ${accounts.find(account => account.id === row.peer?.account)?.name ?? "另一帳戶"}`;
	if (row.investmentAction && !row.category) return investmentLabels[row.investmentAction];
	if (isFlowTransfer(row)) return "本人互轉";
	if (row.kind === "advance") return `應收 ${money(row.amount - (row.own ?? 0), accounts.find(account => account.id === row.account)?.currency)}`;
	if (row.category) return [row.category, row.subcategory, row.meal].filter(Boolean).join(" / ");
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
	const [category, setCategory] = useState("");
	const [subcategory, setSubcategory] = useState("");
	const [accountId, setAccountId] = useState("");
	const [selected, setSelected] = useState<string[]>([]);
	const [open, setOpen] = useState<string[]>(() => {
		const item = params.get("item");
		return item ? [item] : [];
	});
	const [dirty, setDirty] = useState<string[]>([]);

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

	// Every view shares the period and filters, including 全部未處理 and its tab count.
	const missing = missingMeals(data, period.start, period.end);
	const missingIds = new Set(missing.map(row => row.id));
	const cases = [...transactions.filter(row => (row.status !== "done" || row.review) && inRange(row.date, period) && !(pendingMeal(row) && row.amount === 0) && !missingIds.has(row.id)), ...missing];
	const gaps = new Map(cases.map(row => [row.id, recognitionGaps(row, flows)]));
	const group = (row: Transaction) => reviewGroup(row, gaps.get(row.id) ?? []);
	const confirmable = (row: Transaction) => group(row) === "audit";
	const hasFilters = !!(type || category || subcategory || accountId);
	const filtered = cases.filter(row => matchesReviewFilter(row, { query, type, category, subcategory, accountId }, data, flows));
	const counts = Object.fromEntries(Object.keys(reviewViews).map(key => [key, filtered.filter(row => (key === "open" ? isOpenReview(row) : group(row) === key)).length]));
	useEffect(() => {
		setPage(0);
		setSelected([]);
	}, [period.start, period.end]);
	const weekly = totals(
		transactions.filter(row => inRange(row.date, preset("week", today))),
		accounts,
		data.flowCases
	);

	const visible = filtered
		.filter(row => (view === "open" ? isOpenReview(row) : group(row) === view || (row.status === "pending" && open.includes(row.id) && ["todo", "audit"].includes(view))))
		.toSorted((a, b) => b.date.localeCompare(a.date));
	const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / pageSize) - 1));
	const rows = visible.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
	const openRowKey = JSON.stringify(rows.filter(row => open.includes(row.id)).map(row => row.id));
	useEffect(() => {
		const mounted = new Set<string>(JSON.parse(openRowKey));
		setDirty(current => {
			const remaining = current.filter(id => mounted.has(id));
			return remaining.length === current.length ? current : remaining;
		});
	}, [openRowKey]);
	const available = rows.filter(confirmable).map(row => row.id);
	const checked = available.filter(id => selected.includes(id));
	const isAll = available.length > 0 && checked.length === available.length;
	const allExpanded = rows.length > 0 && rows.every(row => open.includes(row.id));
	function toggleRow(id: string) {
		setOpen(items => (items.includes(id) ? items.filter(item => item !== id) : [...items, id]));
	}

	function changeStatus(next: ReviewView) {
		setView(next);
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
			transactions: [...current.transactions.map(row => edits.get(row.id) ?? row), ...next.filter(row => !current.transactions.some(item => item.id === row.id))],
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
				const restoredRows = current.transactions
					.filter(row => previous.has(row.id) || !matchesEdit(row) || !!(flow && row.id === flow.origin && !undoFlow))
					.map(row => {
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
							<summary className={`control control-default ${hasFilters ? "filter-active" : ""}`}>
								<FunnelSimpleIcon size={17} />
								篩選{hasFilters && <span className="filter-dot" />}
							</summary>
							<div className="filter-popover">
								<Field label="分類">
									<Select
										value={category}
										onChange={event => {
											setCategory(event.target.value);
											setSubcategory("");
											refreshFilter();
										}}
									>
										<option value="">全部分類</option>
										<option value="unclassified">未分類</option>
										{categoryNames(data).map(name => (
											<option key={name}>{name}</option>
										))}
									</Select>
								</Field>
								{subcategoriesOf(data, category).length > 0 && (
									<Field label="子分類">
										<Select
											value={subcategory}
											onChange={event => {
												setSubcategory(event.target.value);
												refreshFilter();
											}}
										>
											<option value="">全部子分類</option>
											{subcategoriesOf(data, category).map(name => (
												<option key={name}>{name}</option>
											))}
										</Select>
									</Field>
								)}
								<Field label="交易類型">
									<Select
										value={type}
										onChange={event => {
											setType(event.target.value);
											refreshFilter();
										}}
									>
										<option value="">全部類型</option>
										{Object.entries(transactionTypes).map(([key, value]) => (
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
												{accountLabel(account, data.sources)}
											</option>
										))}
									</Select>
								</Field>
								<Button
									variant="quiet"
									onClick={() => {
										setType("");
										setCategory("");
										setSubcategory("");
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
									const inferredReview = isFlowTransfer(row) ? "transfer" : row.review;
									const info = inferredReview ? reviewInfo[inferredReview] : undefined;
									const Icon =
										inferredReview && inferredReview !== "category"
											? reviewInfo[inferredReview].icon
											: (row.category && categoryIcons[row.category as keyof typeof categoryIcons]) || kindIcon[row.kind];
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
														{!unresolved.length && info && <Badge tone={info.tone}>{reviewLabels[inferredReview!]}</Badge>}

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
														{pendingMeal(row) && <Button onClick={() => replaceRows([{ ...row, status: "done", skip: true, autoSubcategory: false }], "已標記未用餐")}>未用餐</Button>}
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
												<tr className="inline-row" onChangeCapture={() => setDirty(current => (current.includes(row.id) ? current : [...current, row.id]))}>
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
						text={query || hasFilters ? "沒有符合條件的記錄" : status === "pending" ? "目前沒有待核對的項目" : `沒有${reviewViews[view]}的記錄`}
						action={
							(query || hasFilters) && (
								<Button
									onClick={() => {
										setQuery("");
										setType("");
										setCategory("");
										setSubcategory("");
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
				canReapply={!dirty.some(id => open.includes(id))}
				reapply={() => {
					setOpen([]);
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
