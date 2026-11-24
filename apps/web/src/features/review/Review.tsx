import {
	ArrowsClockwiseIcon,
	ArrowsLeftRightIcon,
	ArrowRightIcon,
	CheckCircleIcon,
	CheckIcon,
	ClipboardTextIcon,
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
import { type FormEvent, Fragment, useRef, useState } from "react";
import {
	type Account,
	categories,
	kindLabels,
	meals,
	money,
	reviewLabels,
	shortDate,
	type Status,
	statusLabels,
	type Transaction,
	transactionSchema,
	type Workspace
} from "@/data/model";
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
	useDismissDetails
} from "@/ui/components";

const statuses: Status[] = ["pending", "waiting", "done"];
const statusInfo = {
	pending: { icon: ClipboardTextIcon, tone: "lime" },
	waiting: { icon: ClockIcon, tone: "amber" },
	done: { icon: CheckCircleIcon, tone: "green" }
};
const reviewInfo = {
	category: { icon: TagIcon, tone: "grey" },
	transfer: { icon: ArrowsLeftRightIcon, tone: "blue" },
	advance: { icon: WalletIcon, tone: "purple" },
	meal: { icon: ForkKnifeIcon, tone: "amber" },
	match: { icon: LinkSimpleIcon, tone: "green" }
};
const pageSize = 8;
const pendingMeal = (row: Transaction) => row.status === "pending" && row.review === "meal";
const confirmable = (row: Transaction) =>
	row.status === "pending" && row.review !== "meal" && (row.kind !== "transfer" || !!row.peer);
const categoryIcons = { 餐飲: CoffeeIcon, 交通: TrainIcon, 日用: ReceiptIcon, 訂閱: ReceiptIcon };
function detailText(row: Transaction, accounts: Account[]) {
	if (row.skip) return "已標記未用餐";
	if (row.kind === "transfer" && row.peer)
		return `→ ${accounts.find(account => account.id === row.peer?.account)?.name ?? "另一帳戶"}`;
	if (row.kind === "advance")
		return `應收 ${money(row.amount - (row.own ?? 0), accounts.find(account => account.id === row.account)?.currency)}`;
	if (row.category) return [row.category, row.meal].filter(Boolean).join(" / ");
	return kindLabels[row.kind];
}

type ReviewProps = {
	data: Workspace;
	update: (fn: (data: Workspace) => Workspace) => boolean;
	notify: Notify;
	add: () => void;
	sync: () => void;
	syncing: boolean;
};

export default function Review({ data, update, notify, add, sync, syncing }: ReviewProps) {
	const [status, setStatus] = useState<Status>("pending");
	const [query, setQuery] = useState("");
	const [type, setType] = useState("");
	const [accountId, setAccountId] = useState("");
	const [selected, setSelected] = useState<string[]>([]);
	const [open, setOpen] = useState<string>();
	const [page, setPage] = useState(0);
	const filter = useRef<HTMLDetailsElement>(null);
	useDismissDetails(filter);
	const { accounts, transactions } = data;

	const cases = transactions.filter(row => row.status !== "done" || row.review);
	const counts = Object.fromEntries(
		statuses.map(key => [key, cases.filter(row => row.status === key).length])
	);
	const visible = cases
		.filter(row => {
			const account = accounts.find(item => item.id === row.account);
			const terms = [row.name, row.raw, row.memo, row.category, account?.name]
				.filter(Boolean)
				.join(" ")
				.toLowerCase();
			return (
				row.status === status &&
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

	function changeStatus(next: Status) {
		setStatus(next);
		setType("");
		setAccountId("");
		setSelected([]);
		setOpen(undefined);
		setPage(0);
	}
	function refreshFilter() {
		setSelected([]);
		setOpen(undefined);
		setPage(0);
	}
	function replaceRows(next: Transaction[], feedback: string) {
		const edits = new Map(next.map(row => [row.id, row]));
		const previous = new Map(transactions.filter(row => edits.has(row.id)).map(row => [row.id, row]));
		const saved = update(current => ({
			...current,
			transactions: current.transactions.map(row => edits.get(row.id) ?? row)
		}));
		setSelected(ids => ids.filter(id => !edits.has(id)));
		if (open && edits.has(open)) setOpen(undefined);
		notify(saved ? feedback : `${feedback}（僅保留在本次頁面）`, () => {
			update(current => ({
				...current,
				transactions: current.transactions.map(row =>
					row === edits.get(row.id) || JSON.stringify(row) === JSON.stringify(edits.get(row.id))
						? (previous.get(row.id) ?? row)
						: row
				)
			}));
		});
	}
	function removeDraft(draft: Transaction) {
		const saved = update(current => ({
			...current,
			transactions: current.transactions.filter(row => row.id !== draft.id || row.status !== "waiting")
		}));
		setOpen(undefined);
		notify(saved ? "已刪除暫存" : "已刪除暫存（僅保留在本次頁面）", () => {
			update(current =>
				current.transactions.some(row => row.id === draft.id)
					? current
					: { ...current, transactions: [draft, ...current.transactions] }
			);
		});
	}
	function confirm(items: Transaction[]) {
		const next = items.filter(confirmable).map(row => ({ ...row, status: "done" as const }));
		if (next.length)
			replaceRows(next, next.length === 1 ? `已核對「${next[0].name}」` : `已核對 ${next.length} 筆記錄`);
	}

	return (
		<>
			<PageHead title="每日核對" description="確認匯入明細、配對建議與記帳缺漏。">
				<Button onClick={sync} disabled={syncing}>
					<ArrowsClockwiseIcon size={18} className={syncing ? "spinning" : ""} />
					{syncing ? "同步中…" : "立即同步"}
				</Button>
				<AddButton onClick={add} />
			</PageHead>
			<div className="review-metrics" aria-label="核對概況">
				{statuses.map(key => {
					const { icon: Icon, tone } = statusInfo[key];
					return (
						<button
							type="button"
							className={`review-metric ${status === key ? "metric-active" : ""}`}
							onClick={() => changeStatus(key)}
							aria-pressed={status === key}
							key={key}
						>
							<div className="metric-top">
								<Glyph tone={tone}>
									<Icon size={20} weight="duotone" />
								</Glyph>
								<ArrowRightIcon className="metric-arrow" size={16} />
							</div>
							<div className="review-metric-value">
								<strong>{counts[key]}</strong>
								<span>{statusLabels[key]}</span>
							</div>
						</button>
					);
				})}
			</div>
			<section className="panel review-panel" aria-label="核對清單">
				<div className="review-toolbar">
					<div className="underline-tabs" aria-label="核對狀態">
						{statuses.map(key => (
							<button
								key={key}
								type="button"
								className={status === key ? "active" : ""}
								onClick={() => changeStatus(key)}
								aria-pressed={status === key}
							>
								{statusLabels[key]}
							</button>
						))}
					</div>
					<div className="toolbar-controls">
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
							<summary className={`btn control control-default ${type || accountId ? "filter-active" : ""}`}>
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
						<table className="table data-table review-table">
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
										交易明細
									</th>
									<th className="col-account" scope="col">
										帳戶
									</th>
									<th scope="col" className="col-amount">
										金額
									</th>
									<th scope="col" className="col-suggestion">
										{status === "waiting" ? "記錄狀態" : "建議處理"}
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
										row.review && row.review !== "category"
											? reviewInfo[row.review].icon
											: (row.category && categoryIcons[row.category as keyof typeof categoryIcons]) ||
												kindIcon[row.kind];
									const isOpen = open === row.id;
									return (
										<Fragment key={row.id}>
											<tr
												className={`review-row ${isOpen ? "expanded-row" : ""} ${checked.includes(row.id) ? "selected-row" : ""}`}
											>
												{status === "pending" && (
													<td className="col-check">
														{confirmable(row) && (
															<Checkbox
																aria-label={`選取 ${row.name}`}
																checked={checked.includes(row.id)}
																onChange={event =>
																	setSelected(ids =>
																		event.target.checked ? [...ids, row.id] : ids.filter(id => id !== row.id)
																	)
																}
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
															<span className="row-name">{row.name}</span>
															<span className="row-sub">
																{row.raw ?? row.memo ?? (row.review === "meal" ? "餐費分析" : "手動記錄")}
															</span>
															<span className="narrow-row-meta">
																{shortDate(row.date)} · {account?.name ?? "—"}
															</span>
														</div>
													</div>
												</td>
												<td className="col-account">
													<AccountName account={account} />
												</td>
												<td className="col-amount">
													<span
														className={row.kind === "income" || row.kind === "repayment" ? "positive" : ""}
													>
														{!row.amount ? "—" : money(row.amount, account?.currency)}
													</span>
												</td>
												<td className="col-suggestion">
													<div className="suggestion">
														{info && <Badge tone={info.tone}>{reviewLabels[row.review!]}</Badge>}
														<span className="suggestion-text">
															{row.status === "waiting" ? "等待來源明細" : detailText(row, accounts)}
														</span>
													</div>
												</td>
												<td className="col-action">
													<div className="row-actions">
														{confirmable(row) && (
															<Button
																variant="confirm"
																aria-label={`確認 ${row.name}`}
																title="確認建議"
																onClick={() => confirm([row])}
															>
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
															onClick={() => setOpen(isOpen ? undefined : row.id)}
														>
															{isOpen ? (
																<XIcon size={17} />
															) : pendingMeal(row) ? (
																"處理"
															) : (
																<PencilSimpleIcon size={17} />
															)}
														</Button>
													</div>
												</td>
											</tr>
											{isOpen && (
												<tr className="inline-row">
													<td colSpan={status === "pending" ? 7 : 6}>
														<ReviewEditor
															row={row}
															accounts={accounts}
															onClose={() => setOpen(undefined)}
															onDelete={() => removeDraft(row)}
															onSave={(next, text) => replaceRows([next], text)}
														/>
													</td>
												</tr>
											)}
										</Fragment>
									);
								})}
							</tbody>
						</table>
					</div>
				) : (
					<Empty
						text={
							query || type || accountId
								? "沒有符合條件的記錄"
								: status === "pending"
									? "目前沒有待核對的項目"
									: `沒有${statusLabels[status]}的記錄`
						}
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
					onChange={index => {
						setPage(index);
						setOpen(undefined);
						setSelected([]);
					}}
				/>
			</section>
			<div className="review-foot">
				<span>
					<ArrowsClockwiseIcon size={16} />
					最近同步 {shortDate(data.runs[0].date.slice(0, 10))} {data.runs[0].date.slice(11)}
				</span>
				<a href="#/sync">
					查看同步紀錄 <ArrowRightIcon size={15} />
				</a>
			</div>
		</>
	);
}

function ReviewEditor({
	row,
	accounts,
	onClose,
	onDelete,
	onSave
}: {
	row: Transaction;
	accounts: Account[];
	onClose: () => void;
	onDelete: () => void;
	onSave: (row: Transaction, message: string) => void;
}) {
	const [error, setError] = useState("");
	const [confirmDelete, setConfirmDelete] = useState(false);
	const pending = row.status === "pending";
	const missing = row.review === "meal";
	const transfer = row.kind === "transfer";
	const advance = row.kind === "advance";
	const ownCurrency = accounts.find(account => account.id === row.account)?.currency;
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		const category = fields.get("category") || undefined;
		const meal = category === "餐飲" ? fields.get("meal") || undefined : undefined;
		const name =
			missing && row.amount === 0 ? `${row.meal ?? "餐費"}（補記）` : String(fields.get("name") ?? row.name);
		const peer = transfer
			? {
					...row.peer,
					account: String(fields.get("peer")),
					amount: Number(fields.get("peerAmount")),
					date: row.peer?.date ?? row.date
				}
			: undefined;
		const parsed = transactionSchema.safeParse({
			...row,
			name,
			category,
			meal: missing ? row.meal : meal,
			memo: String(fields.get("memo") ?? row.memo ?? ""),
			peer,
			own: advance ? Number(fields.get("own")) : undefined,
			amount: missing ? Number(fields.get("amount")) : row.amount,
			skip: false,
			manual: missing ? true : row.manual,
			status: pending ? "done" : row.status
		});
		if (!parsed.success) {
			setError("請確認名稱、金額與配對欄位。");
			return;
		}
		onSave(parsed.data, pending ? `已核對「${parsed.data.name}」` : "已儲存修改");
	}
	return (
		<form className="inline-editor" id={`edit-${row.id}`} onSubmit={submit}>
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
						<strong>
							+{money(row.peer.amount, accounts.find(account => account.id === row.peer?.account)?.currency)}
						</strong>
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
				{missing ? (
					<Field label={`${row.meal ?? "餐費"}金額（${ownCurrency ?? "TWD"}）`}>
						<input
							name="amount"
							className="input field-control"
							type="number"
							min="1"
							step="1"
							required
							defaultValue={row.amount || undefined}
						/>
					</Field>
				) : (
					<Field label="交易名稱">
						<input name="name" className="input field-control" defaultValue={row.name} required />
					</Field>
				)}
				{transfer ? (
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
							<input
								name="peerAmount"
								className="input field-control"
								type="number"
								min="0.01"
								step="any"
								defaultValue={row.peer?.amount ?? row.amount}
								required
							/>
						</Field>
					</>
				) : advance ? (
					<Field label={`個人自付（${ownCurrency ?? "TWD"}）`}>
						<input
							name="own"
							className="input field-control"
							type="number"
							min="0"
							max={row.amount}
							step="any"
							defaultValue={row.own ?? 0}
							required
						/>
					</Field>
				) : (
					!missing &&
					row.kind !== "repayment" && (
						<>
							<Field label="分類">
								<Select defaultValue={row.category ?? "其他"} name="category">
									{categories.map(category => (
										<option key={category}>{category}</option>
									))}
								</Select>
							</Field>
							<Field label="餐別">
								<Select defaultValue={row.meal ?? ""} name="meal">
									<option value="">未指定</option>
									{meals.map(meal => (
										<option key={meal}>{meal}</option>
									))}
								</Select>
							</Field>
						</>
					)
				)}
				<Field label="備註">
					<input name="memo" className="input field-control" defaultValue={row.memo} />
				</Field>
			</div>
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
				{pending && missing && (
					<Button onClick={() => onSave({ ...row, status: "done", skip: true }, "已標記未用餐")}>
						這餐未用餐
					</Button>
				)}
				{pending && transfer && (
					<Button
						onClick={() =>
							onSave(
								{ ...row, kind: "expense", review: "category", category: "其他", peer: undefined },
								"已退回分類核對"
							)
						}
					>
						取消配對建議
					</Button>
				)}
				{row.status === "done" && (
					<Button onClick={() => onSave({ ...row, status: "pending", skip: false }, "已移回待核對")}>
						移回待核對
					</Button>
				)}
				<Button variant="primary" type="submit" disabled={confirmDelete}>
					{missing && pending ? "補記並確認" : pending ? "儲存並確認" : "儲存修改"}
				</Button>
			</div>
		</form>
	);
}
